// ===== API 请求/响应类型 =====

export interface LarkApiResponse<T = any> {
  err_code?: number;
  err_msg?: string;
  data: T;
}

// ===== 工作项相关 =====

export interface WorkItemType {
  name: string;
  api_name: string;
  type_key: string;
  is_disable: number; // 1=已禁用, 2=未禁用
}

export interface WorkItemListItem {
  id: string;
  name: string;
  fields?: WorkItemField[];
  work_item_status?: {
    state_key?: string;
    updated_at: number;
    is_archived_state?: boolean;
    is_init_state?: boolean;
  };
}

export interface WorkItemField {
  field_key: string;
  field_value: any;
  field_type_key?: string;
}

export interface WorkItemDetail {
  id: string;
  name: string;
  fields: WorkItemField[];
  workflow_infos?: {
    workflow_nodes: WorkflowNode[];
  };
}

// ===== 工作流相关 =====

export interface WorkflowNode {
  id: string;
  name?: string;
  status: number; // 3=已完成
  actual_start_time?: number;
  actual_finish_time?: number;
  schedules?: NodeSchedule[];
  fields?: WorkItemField[];
}

export interface NodeSchedule {
  owners: string[];
  points?: number;
  estimate_start_date?: number;
  estimate_end_date?: number;
}

// ===== 用户/团队相关 =====

export interface TeamMember {
  user_key: string;
  name?: string;
  name_en?: string;
  email?: string;
  role?: string;
}

// ===== 绩效统计相关 =====

export interface PointItem {
  link: string;
  projectName: string;
  point: number;
}

export interface ProjectPointItem extends PointItem {}
export interface BugPointItem extends PointItem {}

export interface ProjectResultMap {
  [userId: string]: ProjectPointItem[];
}

export interface BugsResultMap {
  [userId: string]: BugPointItem[];
}

export interface MergedResults {
  [userId: string]: {
    projects: ProjectPointItem[];
    bugs: BugPointItem[];
  };
}

export interface ProjectDetailResult {
  link: string;
  projectId: string;
  projectName: string;
  frontendOwner: string;
  backendOwner: string;
  frontendUserStoryPoints: number;
  backendUserStoryPoints: number;
  actualFinishTime: number;
}

// ===== CSV 导出相关 =====

export interface CsvDataItem {
  link: string;
  projectName: string;
  point: number;
  类型: string;
}

// ===== CLI 选项 =====

export interface GlobalOptions {
  projectKey?: string;
  format: 'json' | 'table' | 'csv';
  verbose: boolean;
}
