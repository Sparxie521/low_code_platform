/**
 * 提交前只处理暂存区文件，保证提交进仓库的代码一定过了 lint + 格式化。
 *
 * --no-warn-ignored：暂存区里的 *.d.ts 在 ESLint 里是忽略文件，
 * 不加这个参数会被当成 "warning" 而 --max-warnings=0 直接失败。
 */
export default {
  '*.{ts,tsx}': ['eslint --fix --max-warnings=0 --no-warn-ignored', 'prettier --write'],
  '*.{js,mjs,cjs,json,md,yml,yaml,css,html}': ['prettier --write'],
};
