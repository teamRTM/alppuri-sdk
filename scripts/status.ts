// SPDX-License-Identifier: AGPL-3.0-only
/**
 * `pnpm test` 결과로 README 의 배지와 테스트 현황 표를 만든다.
 *
 *   pnpm status          다시 만든다
 *   pnpm status --check  커밋된 값이 실제 결과와 다르면 실패한다(CI)
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type Counts = { readonly total: number; readonly covered: number };
type Coverage = Readonly<Record<'lines' | 'statements' | 'functions' | 'branches', Counts>>;
type TestReport = {
  readonly success: boolean;
  readonly numTotalTests: number;
  readonly numPassedTests: number;
  readonly testResults: readonly {
    readonly name: string;
    readonly assertionResults: readonly { readonly status: string }[];
  }[];
};

const PACKAGES = ['validator', 'standards', 'attestation-core'] as const;
const METRICS = ['lines', 'statements', 'functions', 'branches'] as const;

const pathOf = (path: string): string => fileURLToPath(new URL(`../${path}`, import.meta.url));
const read = (path: string): string => readFileSync(pathOf(path), 'utf8');
const number = (value: number): string => value.toLocaleString('en-US');
// 실제보다 높아 보이지 않게 내림한다.
const percent = (covered: number, total: number): number =>
  total === 0 ? 100 : Math.floor((covered / total) * 100);

// Verdana 12px 의 대략적인 글자 폭. 글꼴이 달라도 textLength 가 폭을 맞춘다.
const charWidth = (char: string): number => {
  if (/[ijl.,| ]/u.test(char)) return 4;
  if (/[frt-]/u.test(char)) return 5;
  if (/[mwMW%]/u.test(char)) return 12;
  return /[A-Z]/u.test(char) ? 8.4 : 7.5;
};

const badge = (label: string, value: string, color: string, ink = '#fff'): string => {
  const widthOf = (text: string): number =>
    Math.round([...text].reduce((acc, char) => acc + charWidth(char), 16));
  const [left, right] = [widthOf(label), widthOf(value)];
  const text = (content: string, x: number, width: number, fill: string): string =>
    `<text x="${x + width / 2}" y="18" fill="${fill}" textLength="${width - 16}">${content}</text>`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${left + right}" height="26" role="img" aria-label="${label}: ${value}">`,
    `<title>${label}: ${value}</title>`,
    `<rect width="${left}" height="26" fill="#333"/><rect x="${left}" width="${right}" height="26" fill="${color}"/>`,
    '<g font-family="Verdana,DejaVu Sans,sans-serif" font-size="12" text-anchor="middle">',
    text(label, 0, left, '#fff'),
    text(value, left, right, ink),
    '</g></svg>\n',
  ].join('');
};

const tests = JSON.parse(read('coverage/tests.json')) as TestReport;
const coverage = JSON.parse(read('coverage/coverage-summary.json')) as Readonly<
  Record<string, Coverage>
>;
const total = coverage['total'];
if (!tests.success || tests.numPassedTests !== tests.numTotalTests || total === undefined) {
  throw new Error('통과하지 못한 테스트가 있다. 먼저 pnpm test 를 통과시킨다.');
}

const coverageOf = (name: string, metric: (typeof METRICS)[number]): number => {
  const files = Object.entries(coverage).filter(([path]) => path.includes(`/packages/${name}/`));
  const sum = (key: keyof Counts): number =>
    files.reduce((acc, [, file]) => acc + file[metric][key], 0);
  return percent(sum('covered'), sum('total'));
};
const testsOf = (name: string): number =>
  tests.testResults
    .filter((file) => file.name.includes(`/packages/${name}/`))
    .reduce((acc, file) => acc + file.assertionResults.length, 0);

const lines = percent(total.lines.covered, total.lines.total);
const row = (cells: readonly (string | number)[]): string => `| ${cells.join(' | ')} |`;
const table = [
  row(['패키지', '통과한 테스트', ...METRICS]),
  row(['---', '---:', ...METRICS.map(() => '---:')]),
  ...PACKAGES.map((name) =>
    row([
      `\`${name}\``,
      number(testsOf(name)),
      ...METRICS.map((metric) => `${coverageOf(name, metric)}%`),
    ]),
  ),
  row([
    '**전체**',
    `**${number(tests.numPassedTests)}**`,
    ...METRICS.map((metric) => `**${percent(total[metric].covered, total[metric].total)}%**`),
  ]),
].join('\n');

const README_BLOCK = /(<!-- status:start -->\n)[\s\S]*?(\n<!-- status:end -->)/u;
const readme = read('README.md');
if (!README_BLOCK.test(readme)) {
  throw new Error('README.md 에 status 표식이 없다.');
}

const version = read('VERSION').trim();
const outputs: Readonly<Record<string, string>> = {
  'README.md': readme.replace(README_BLOCK, (_, start: string, end: string) => start + table + end),
  'assets/badges/tests.svg': badge('tests', `${number(tests.numPassedTests)} passed`, '#2ea043'),
  'assets/badges/coverage.svg': badge(
    'coverage',
    `${lines}%`,
    lines >= 85 ? '#b6e83a' : '#e5534b',
    lines >= 85 ? '#111' : '#fff',
  ),
  'assets/badges/version.svg': badge('version', `v${version}`, '#3399ff'),
  'assets/badges/standard.svg': badge('standard', '0.1 draft', '#ffc83d', '#111'),
  'assets/badges/license.svg': badge('license', 'AGPL-3.0', '#fff', '#111'),
};

const stale = Object.entries(outputs).filter(([path, content]) => {
  try {
    return read(path) !== content;
  } catch {
    return true;
  }
});

if (process.argv.includes('--check')) {
  if (stale.length > 0) {
    process.stderr.write(
      `실제 테스트 결과와 다르다: ${stale.map(([path]) => path).join(', ')}\npnpm test && pnpm status 를 실행하고 커밋한다.\n`,
    );
    process.exit(1);
  }
} else {
  mkdirSync(pathOf('assets/badges'), { recursive: true });
  stale.forEach(([path, content]) => writeFileSync(pathOf(path), content));
}
process.stdout.write(`tests ${number(tests.numPassedTests)}, line coverage ${lines}%\n`);
