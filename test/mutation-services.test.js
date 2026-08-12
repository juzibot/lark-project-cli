const assert = require('node:assert/strict');
const test = require('node:test');

require('ts-node/register/transpile-only');
const { PreviewStore } = require('../src/services/preview-store');
const { WorkItemMutationService } = require('../src/services/work-item-mutation-service');
const { ApiClient, validateAttachmentUrl } = require('../src/services/api-client');
const { createMcpServer } = require('../src/mcp/server');
const { toMutationInput } = require('../src/mcp/server');
const { getMissingConfigKeys, isConfigComplete } = require('../src/utils/config-path');

test('预览不会发起写请求，并生成绑定请求参数的一次性令牌', () => {
  const calls = [];
  const client = {
    post: async (...args) => calls.push(args),
    put: async (...args) => calls.push(args),
  };
  const service = new WorkItemMutationService(client, new PreviewStore({ now: () => 1_000 }));

  const preview = service.preview({
    action: 'create_work_item',
    type: '用户故事',
    name: '支持预览提交',
    fields: { priority: 'P1' },
  });

  assert.equal(calls.length, 0);
  assert.equal(preview.action, 'create_work_item');
  assert.equal(preview.target.type, 'story');
  assert.equal(preview.target.name, '支持预览提交');
  assert.ok(preview.operationToken);
});

test('提交只接受匹配且未过期的一次性预览令牌', async () => {
  const requests = [];
  const client = {
    post: async (path, body) => {
      requests.push({ path, body });
      return { id: '1001', name: body.name };
    },
    put: async () => assert.fail('创建操作不应调用 PUT'),
  };
  const store = new PreviewStore({ now: () => 1_000, ttlMs: 500 });
  const service = new WorkItemMutationService(client, store);
  const input = {
    action: 'create_work_item',
    type: 'story',
    name: '支持预览提交',
    fields: { priority: 'P1' },
  };
  const preview = service.preview(input);

  const result = await service.commit({ ...input, operationToken: preview.operationToken });
  assert.deepEqual(requests, [{
    path: 'work_item/create',
    body: {
      work_item_type_key: 'story',
      name: '支持预览提交',
      field_value_pairs: [{ field_key: 'priority', field_value: 'P1' }],
    },
  }]);
  assert.equal(result.id, '1001');

  await assert.rejects(
    service.commit({ ...input, operationToken: preview.operationToken }),
    /已使用或不存在/,
  );
});

test('令牌会拒绝变更后的参数及已过期的预览', async () => {
  let now = 1_000;
  const service = new WorkItemMutationService(
    { post: async () => ({ id: '1001' }), put: async () => ({}) },
    new PreviewStore({ now: () => now, ttlMs: 100 }),
  );
  const input = {
    action: 'add_comment',
    type: 'issue',
    id: '99',
    content: '复现完成',
  };
  const preview = service.preview(input);

  await assert.rejects(
    service.commit({ ...input, content: '内容被篡改', operationToken: preview.operationToken }),
    /参数不匹配/,
  );

  now = 1_101;
  await assert.rejects(
    service.commit({ ...input, operationToken: preview.operationToken }),
    /已过期/,
  );
});

test('更新、流转、评论、附件和空间关联解绑使用各自的写入契约', async () => {
  const calls = [];
  const client = {
    post: async (path, body) => (calls.push({ method: 'POST', path, body }), {}),
    put: async (path, body) => (calls.push({ method: 'PUT', path, body }), {}),
    delete: async (path, body) => (calls.push({ method: 'DELETE', path, body }), {}),
    uploadFile: async (...args) => (calls.push({ method: 'UPLOAD', args }), {}),
  };
  const service = new WorkItemMutationService(client, new PreviewStore({ now: () => 1_000 }));
  const mutations = [
    { action: 'update_work_item', type: 'issue', id: '7', fields: { priority: 'P0' } },
    { action: 'transition_work_item', type: 'issue', id: '7', transitionId: 42, roleOwners: [{ role: 'owner', owners: ['u_1'] }] },
    { action: 'add_comment', type: 'issue', id: '7', content: '已修复' },
    { action: 'update_comment', type: 'issue', id: '7', commentId: '2', content: '已验证' },
    { action: 'upload_attachment', type: 'issue', id: '7', field: 'attachment', url: 'https://example.test/a.txt', fieldAlias: '附件' },
    { action: 'unlink_space_relation', type: 'issue', id: '7', relationWorkItemId: '8', relationRuleId: 'rule-1' },
  ];

  for (const mutation of mutations) {
    const preview = service.preview(mutation);
    await service.commit({ ...mutation, operationToken: preview.operationToken });
  }

  assert.deepEqual(calls, [
    { method: 'PUT', path: 'work_item/issue/7', body: { update_fields: [{ field_key: 'priority', field_value: 'P0' }] } },
    { method: 'POST', path: 'workflow/issue/7/node/state_change', body: { transition_id: 42, role_owners: [{ role: 'owner', owners: ['u_1'] }] } },
    { method: 'POST', path: 'work_item/issue/7/comment/create', body: { content: '已修复' } },
    { method: 'PUT', path: 'work_item/issue/7/comment/2', body: { content: '已验证' } },
    { method: 'UPLOAD', args: ['issue', '7', 'attachment', 'https://example.test/a.txt', '附件'] },
    { method: 'DELETE', path: 'relation/issue/7', body: { relation_work_item_id: '8', relation_rule_id: 'rule-1' } },
  ]);
});

test('MCP Server 可以在不联网的情况下完成工具注册', () => {
  const server = createMcpServer({});
  assert.ok(server.server);
});

test('创建失败后可用相同预览令牌和幂等键安全重试', async () => {
  const idempotencyKeys = [];
  let attempts = 0;
  const service = new WorkItemMutationService({
    post: async (_path, _body, config) => {
      idempotencyKeys.push(config.headers['X-IDEM-UUID']);
      attempts += 1;
      if (attempts === 1) throw new Error('socket timeout');
      return { work_item_id: '101' };
    },
    put: async () => ({}),
    delete: async () => ({}),
    uploadFile: async () => ({}),
  }, new PreviewStore({ now: () => 1_000 }));
  const mutation = { action: 'create_work_item', type: 'story', name: '可重试任务' };
  const preview = service.preview(mutation);

  await assert.rejects(service.commit({ ...mutation, operationToken: preview.operationToken }), /socket timeout/);
  await service.commit({ ...mutation, operationToken: preview.operationToken });
  assert.equal(idempotencyKeys.length, 2);
  assert.equal(idempotencyKeys[0], idempotencyKeys[1]);
});

test('附件下载只接受 HTTPS 公网地址', async () => {
  await assert.rejects(validateAttachmentUrl('http://example.com/a.txt'), /仅允许 HTTPS/);
  await assert.rejects(validateAttachmentUrl('https://127.0.0.1/a.txt'), /内网地址/);
  await assert.rejects(validateAttachmentUrl('https://169.254.169.254/latest/meta-data'), /内网地址/);
  await assert.rejects(validateAttachmentUrl('https://[::1]/a.txt'), /非公网地址|内网地址/);
  await assert.rejects(validateAttachmentUrl('https://[::ffff:127.0.0.1]/a.txt'), /非公网地址|内网地址/);
});

test('MCP 控制字段不参与预览令牌指纹', () => {
  const previewMutation = toMutationInput({ type: 'issue', id: '7', content: '已修复', mode: 'preview' }, 'add_comment');
  const commitMutation = toMutationInput({ type: 'issue', id: '7', content: '已修复', mode: 'commit', operationToken: 'token' }, 'add_comment');

  assert.deepEqual(previewMutation, commitMutation);
  assert.deepEqual(previewMutation, { action: 'add_comment', type: 'issue', id: '7', content: '已修复' });
});

test('MCP 预览和提交可使用不同 mode 完成同一次写入', async () => {
  const calls = [];
  const service = new WorkItemMutationService({
    post: async (path, body) => (calls.push({ path, body }), { comment_id: '8' }),
    put: async () => ({}), delete: async () => ({}), uploadFile: async () => ({}),
  }, new PreviewStore({ now: () => 1_000 }));
  const previewMutation = toMutationInput({ type: 'issue', id: '7', content: '已修复', mode: 'preview' }, 'add_comment');
  const preview = service.preview(previewMutation);
  const commitMutation = toMutationInput({ type: 'issue', id: '7', content: '已修复', mode: 'commit', operationToken: preview.operationToken }, 'add_comment');

  await service.commit({ ...commitMutation, operationToken: preview.operationToken });
  assert.deepEqual(calls, [{ path: 'work_item/issue/7/comment/create', body: { content: '已修复' } }]);
});

test('仅通过环境变量提供凭据时配置校验通过', () => {
  const keys = ['LARK_PROJECT_KEY', 'LARK_PLUGIN_ID', 'LARK_PLUGIN_SECRET', 'LARK_USER_KEY'];
  const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    LARK_PROJECT_KEY: 'env-project',
    LARK_PLUGIN_ID: 'env-plugin',
    LARK_PLUGIN_SECRET: 'env-secret',
    LARK_USER_KEY: 'env-user',
  });
  try {
    assert.equal(isConfigComplete({}), true);
    assert.deepEqual(getMissingConfigKeys({}), []);
  } finally {
    for (const key of keys) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  }
});

test('空环境变量不会覆盖已有有效配置', () => {
  const key = 'LARK_PLUGIN_SECRET';
  const original = process.env[key];
  process.env[key] = '';
  try {
    assert.equal(isConfigComplete({
      LARK_PROJECT_KEY: 'project', LARK_PLUGIN_ID: 'plugin', LARK_PLUGIN_SECRET: 'secret', LARK_USER_KEY: 'user',
    }), true);
  } finally {
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
  }
});

test('附件 URL 拒绝 IPv4-compatible IPv6 私网地址', async () => {
  await assert.rejects(validateAttachmentUrl('https://[::127.0.0.1]/a.txt'), /非公网地址|内网地址/);
  await assert.rejects(validateAttachmentUrl('https://[::192.168.1.1]/a.txt'), /非公网地址|内网地址/);
  await assert.rejects(validateAttachmentUrl('https://[::7f00:1]/a.txt'), /非公网地址|内网地址/);
  await assert.rejects(validateAttachmentUrl('https://[::c0a8:101]/a.txt'), /非公网地址|内网地址/);
});

test('创建请求附加幂等键时仍保留插件认证请求头', async () => {
  const client = new ApiClient({
    baseUrl: 'https://project.feishu.cn', projectKey: 'project', pluginId: 'plugin', pluginSecret: 'secret', userKey: 'user',
  });
  let request;
  client.http = {
    post: async () => ({ data: { data: { token: 'plugin-token' } } }),
    request: async (config) => {
      request = config;
      return { data: { data: { work_item_id: '1' } } };
    },
  };

  await client.post('work_item/create', { name: '验证' }, { headers: { 'X-IDEM-UUID': 'idempotency-key' } });

  assert.deepEqual(request.headers, {
    'X-Plugin-Token': 'plugin-token',
    'X-User-Key': 'user',
    'Content-Type': 'application/json',
    'X-IDEM-UUID': 'idempotency-key',
  });
});
