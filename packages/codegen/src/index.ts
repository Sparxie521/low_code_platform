/**
 * 代码生成器（第 1 周占位，第 6 周由 D 实现）
 *
 * 目标：把表单 DSL 导出成一个**本地能 pnpm i && pnpm dev 跑起来**的 React 工程，
 * 这是和商业低代码平台拉开差距的点（它们一般不给源码）。
 *
 * 实现顺序（第 6 周）：
 * 1. 固定模板：Vite + React + TS + Ant Design；
 * 2. 按 fields 生成 Form.tsx 与 types.ts；
 * 3. 生成 package.json / vite.config.ts / README；
 * 4. 打包成 zip 让用户下载。
 */

export interface GeneratedFile {
  /** 相对导出目录的路径，例：src/Form.tsx */
  path: string;
  content: string;
}

export const CODEGEN_TARGETS = ['react-vite'] as const;

export type CodegenTarget = (typeof CODEGEN_TARGETS)[number];

/**
 * 把 DSL 生成为一组文件。
 * @throws 第 6 周实现前调用会抛错。
 */
export function generate(_input: unknown, _target: CodegenTarget = 'react-vite'): GeneratedFile[] {
  throw new Error('代码生成器尚未实现：计划第 6 周由 D 交付');
}
