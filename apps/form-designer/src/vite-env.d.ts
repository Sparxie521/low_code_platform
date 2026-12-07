/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 流程设计器地址（iframe 嵌入用），默认 http://localhost:5174 */
  readonly VITE_FLOW_DESIGNER_URL?: string;
  /** 后端 API 地址，默认走 Vite 代理（同源 /api），生产环境配完整地址 */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
