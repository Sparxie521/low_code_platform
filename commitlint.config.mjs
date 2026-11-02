/**
 * 提交信息规范：<type>(<scope>): <中文简述>
 * 例：feat(materials): 增加日期选择器物料
 * 详见 docs/CONTRIBUTING.md
 */
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'type-enum': [
      2,
      'always',
      [
        'feat',
        'fix',
        'docs',
        'style',
        'refactor',
        'perf',
        'test',
        'chore',
        'ci',
        'build',
        'revert',
      ],
    ],
    'scope-enum': [
      1,
      'always',
      [
        'web',
        'api',
        'flow',
        'dsl',
        'expr',
        'materials',
        'renderer',
        'codegen',
        'repo',
        'ci',
        'docs',
        'deps',
      ],
    ],
    'subject-empty': [2, 'never'],
    'subject-full-stop': [0, 'never'],
    'subject-case': [0, 'always'],
    'header-max-length': [2, 'always', 100],
  },
};
