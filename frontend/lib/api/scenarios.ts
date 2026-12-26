import type { AgentRole, EventDataMap, Finding, HunterKind, RunEventType } from '../types';

export interface ScenarioAttempt {
  readonly summary: string;
  readonly passed: boolean;
  readonly output: string;
}

export interface ScenarioPass {
  readonly attempts: readonly ScenarioAttempt[];
  readonly findings: readonly Finding[];
  readonly review: string;
}

export interface ScenarioRound {
  readonly plan: readonly string[];
  readonly testWriterSummary: string;
  readonly passes: readonly ScenarioPass[];
  readonly diff: string;
}

export type ScenarioStep = {
  [T in RunEventType]: {
    readonly delayMs: number;
    readonly type: T;
    readonly agent: AgentRole | null;
    readonly data: EventDataMap[T];
  };
}[RunEventType];

// 1 plays a run in about 35 to 60 seconds. Use 1.5 for slower, 0.7 for faster.
const PACE = 1;
const HUNTER_ORDER: readonly HunterKind[] = ['logic', 'security', 'edge'];

// The test output and diffs below come from running this code in the DevCrew Docker sandbox.

const SLUGIFY_TESTS_1 = `✖ converts words and spaces to a lowercase hyphenated slug (4.385981ms)
✖ removes punctuation, collapses hyphens, and handles empty input (0.827735ms)
ℹ tests 2
ℹ suites 0
ℹ pass 0
ℹ fail 2
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 181.523063

✖ failing tests:

test at tests/acceptance/slugify.test.js:5:1
✖ converts words and spaces to a lowercase hyphenated slug (4.385981ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  
  + '-multiple-spaces-'
  - 'multiple-spaces'
  
      at TestContext.<anonymous> (file:///workspace/tests/acceptance/slugify.test.js:7:10)
      at Test.runInAsyncScope (node:internal/test_runner/test:882:14)
      at Test.run (node:internal/test_runner/test:1432:25)
      at Test.start (node:internal/test_runner/test:1292:17)
      at startSubtestAfterBootstrap (node:internal/test_runner/harness:358:17) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: '-multiple-spaces-',
    expected: 'multiple-spaces',
    operator: 'strictEqual',
    diff: 'simple'
  }

test at tests/acceptance/slugify.test.js:10:1
✖ removes punctuation, collapses hyphens, and handles empty input (0.827735ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  
  + 'clean-urls-2026-'
  - 'clean-urls-2026'
                    ^
  
      at TestContext.<anonymous> (file:///workspace/tests/acceptance/slugify.test.js:11:10)
      at Test.runInAsyncScope (node:internal/test_runner/test:882:14)
      at Test.run (node:internal/test_runner/test:1432:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:1004:18)
      at Test.postRun (node:internal/test_runner/test:1572:19)
      at Test.run (node:internal/test_runner/test:1497:12)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:358:3) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 'clean-urls-2026-',
    expected: 'clean-urls-2026',
    operator: 'strictEqual',
    diff: 'simple'
  }

[Extra tests (non-blocking): passed]
✔ keeps an existing slug unchanged (1.21233ms)
✔ turns tabs and newlines into one hyphen (0.268994ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 144.69933`;

const SLUGIFY_TESTS_2 = `✔ converts words and spaces to a lowercase hyphenated slug (1.443989ms)
✔ removes punctuation, collapses hyphens, and handles empty input (0.300515ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 155.30266

[Extra tests (non-blocking): passed]
✔ keeps an existing slug unchanged (1.180875ms)
✔ turns tabs and newlines into one hyphen (0.164403ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 122.982519`;

const SLUGIFY_DIFF_2 = `diff --git a/src/slugify.js b/src/slugify.js
index faf899c..b7f871d 100644
--- a/src/slugify.js
+++ b/src/slugify.js
@@ -1,8 +1,6 @@
-/**
- * Convert input text into a URL-safe lowercase hyphenated slug.
- * @param {string} text
- * @returns {string}
- */
-export function slugify(text) {
-  return '';
-}
+export function slugify(text) {
+  return text
+    .toLowerCase()
+    .replace(/[^a-z0-9]+/g, '-')
+    .replace(/^-+|-+$/g, '');
+}
diff --git a/tests/extra/slugify.test.js b/tests/extra/slugify.test.js
new file mode 100644
index 0000000..d6b6869
--- /dev/null
+++ b/tests/extra/slugify.test.js
@@ -0,0 +1,11 @@
+import assert from 'node:assert/strict';
+import test from 'node:test';
+import { slugify } from '../../src/slugify.js';
+
+test('keeps an existing slug unchanged', () => {
+  assert.equal(slugify('already-a-slug'), 'already-a-slug');
+});
+
+test('turns tabs and newlines into one hyphen', () => {
+  assert.equal(slugify('one\\t\\ntwo'), 'one-two');
+});`;

const REVERSE_WORDS_TESTS_1 = `✔ example 1 (1.106753ms)
✖ example 2 (1.090616ms)
✔ example 3 (0.117586ms)
ℹ tests 3
ℹ suites 0
ℹ pass 2
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 185.634756

✖ failing tests:

test at tests/acceptance/reverse-words.test.js:9:1
✖ example 2 (1.090616ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
  + actual - expected
  
  + '  fox   quick the  '
  - 'fox quick the'
  
      at TestContext.<anonymous> (file:///workspace/tests/acceptance/reverse-words.test.js:10:10)
      at Test.runInAsyncScope (node:internal/test_runner/test:882:14)
      at Test.run (node:internal/test_runner/test:1432:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:1004:18)
      at Test.postRun (node:internal/test_runner/test:1572:19)
      at Test.run (node:internal/test_runner/test:1497:12)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:358:3) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: '  fox   quick the  ',
    expected: 'fox quick the',
    operator: 'deepStrictEqual',
    diff: 'simple'
  }

[Extra tests (non-blocking): failed]
✔ returns a single word unchanged (1.751001ms)
✖ treats tabs and newlines as spaces (1.733217ms)
ℹ tests 2
ℹ suites 0
ℹ pass 1
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 141.909784

✖ failing tests:

test at tests/extra/reverse-words.test.js:9:1
✖ treats tabs and newlines as spaces (1.733217ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  
  + 'one\\ttwo\\nthree'
  - 'three two one'
  
      at TestContext.<anonymous> (file:///workspace/tests/extra/reverse-words.test.js:10:10)
      at Test.runInAsyncScope (node:internal/test_runner/test:882:14)
      at Test.run (node:internal/test_runner/test:1432:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:1004:18)
      at Test.postRun (node:internal/test_runner/test:1572:19)
      at Test.run (node:internal/test_runner/test:1497:12)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:358:3) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 'one\\ttwo\\nthree',
    expected: 'three two one',
    operator: 'strictEqual',
    diff: 'simple'
  }`;

const REVERSE_WORDS_TESTS_2 = `✔ example 1 (1.852159ms)
✔ example 2 (0.15421ms)
✔ example 3 (0.149932ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 155.134442

[Extra tests (non-blocking): passed]
✔ returns a single word unchanged (0.98534ms)
✔ treats tabs and newlines as spaces (0.16968ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 111.622934`;

const REVERSE_WORDS_DIFF_2 = `diff --git a/src/reverse-words.js b/src/reverse-words.js
index 1b744b8..eb1ce41 100644
--- a/src/reverse-words.js
+++ b/src/reverse-words.js
@@ -1,3 +1,3 @@
 export function reverseWords(input) {
-  return undefined;
+  return input.trim().split(/\\s+/).reverse().join(' ');
 }
diff --git a/tests/extra/reverse-words.test.js b/tests/extra/reverse-words.test.js
new file mode 100644
index 0000000..3d90c47
--- /dev/null
+++ b/tests/extra/reverse-words.test.js
@@ -0,0 +1,11 @@
+import assert from 'node:assert/strict';
+import test from 'node:test';
+import { reverseWords } from '../../src/reverse-words.js';
+
+test('returns a single word unchanged', () => {
+  assert.equal(reverseWords('hello'), 'hello');
+});
+
+test('treats tabs and newlines as spaces', () => {
+  assert.equal(reverseWords('one\\ttwo\\nthree'), 'three two one');
+});`;

const MASK_EMAIL_TESTS_1 = `✔ example 1 (0.950021ms)
✔ example 2 (0.135677ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 209.537098

[Extra tests (non-blocking): passed]
✔ masks a one-letter name (1.572169ms)
✔ keeps the whole subdomain (0.345242ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 199.514481`;

const MASK_EMAIL_TESTS_2 = `✔ example 1 (1.977264ms)
✔ example 2 (0.221281ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 168.778259

[Extra tests (non-blocking): passed]
✔ masks a one-letter name (1.132981ms)
✔ keeps the whole subdomain (0.170214ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 130.58027`;

const MASK_EMAIL_DIFF_2 = `diff --git a/src/mask-email.js b/src/mask-email.js
index 710d499..1f36fe8 100644
--- a/src/mask-email.js
+++ b/src/mask-email.js
@@ -1,3 +1,7 @@
 export function maskEmail(input) {
-  return undefined;
+  const at = input.lastIndexOf('@');
+  if (at < 1 || at === input.length - 1) {
+    return '';
+  }
+  return \`\${input[0]}***\${input.slice(at)}\`;
 }
diff --git a/tests/extra/mask-email.test.js b/tests/extra/mask-email.test.js
new file mode 100644
index 0000000..87657e0
--- /dev/null
+++ b/tests/extra/mask-email.test.js
@@ -0,0 +1,11 @@
+import assert from 'node:assert/strict';
+import test from 'node:test';
+import { maskEmail } from '../../src/mask-email.js';
+
+test('masks a one-letter name', () => {
+  assert.equal(maskEmail('a@example.com'), 'a***@example.com');
+});
+
+test('keeps the whole subdomain', () => {
+  assert.equal(maskEmail('sam@mail.example.com'), 's***@mail.example.com');
+});`;

const FORMAT_DURATION_TESTS_1 = `✔ example 1 (1.032144ms)
✔ example 2 (0.115981ms)
✔ example 3 (0.178804ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 200.677431

[Extra tests (non-blocking): passed]
✔ shows only hours for a whole hour (0.96691ms)
✔ skips zero minutes (0.154834ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 147.137653`;

const FORMAT_DURATION_DIFF_1 = `diff --git a/src/format-duration.js b/src/format-duration.js
index be0b40a..56a8d06 100644
--- a/src/format-duration.js
+++ b/src/format-duration.js
@@ -1,3 +1,10 @@
 export function formatDuration(input) {
-  return undefined;
+  const hours = Math.floor(input / 3600);
+  const minutes = Math.floor((input % 3600) / 60);
+  const seconds = input % 60;
+  const parts = [];
+  if (hours) parts.push(\`\${hours}h\`);
+  if (minutes) parts.push(\`\${minutes}m\`);
+  if (seconds || parts.length === 0) parts.push(\`\${seconds}s\`);
+  return parts.join(' ');
 }
diff --git a/tests/extra/format-duration.test.js b/tests/extra/format-duration.test.js
new file mode 100644
index 0000000..cd94df4
--- /dev/null
+++ b/tests/extra/format-duration.test.js
@@ -0,0 +1,11 @@
+import assert from 'node:assert/strict';
+import test from 'node:test';
+import { formatDuration } from '../../src/format-duration.js';
+
+test('shows only hours for a whole hour', () => {
+  assert.equal(formatDuration(3600), '1h');
+});
+
+test('skips zero minutes', () => {
+  assert.equal(formatDuration(7205), '2h 5s');
+});`;

const FORMAT_DURATION_TESTS_2 = `✔ example 1 (2.736109ms)
✔ example 2 (0.227169ms)
✔ example 3 (0.205793ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 193.56761

[Extra tests (non-blocking): passed]
✔ shows only hours for a whole hour (1.035313ms)
✔ skips zero minutes (0.118588ms)
✔ returns 0s for negative numbers (0.165638ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 159.712427`;

const FORMAT_DURATION_DIFF_2 = `diff --git a/src/format-duration.js b/src/format-duration.js
index be0b40a..8f1d543 100644
--- a/src/format-duration.js
+++ b/src/format-duration.js
@@ -1,3 +1,11 @@
 export function formatDuration(input) {
-  return undefined;
+  if (input <= 0) return '0s';
+  const hours = Math.floor(input / 3600);
+  const minutes = Math.floor((input % 3600) / 60);
+  const seconds = input % 60;
+  const parts = [];
+  if (hours) parts.push(\`\${hours}h\`);
+  if (minutes) parts.push(\`\${minutes}m\`);
+  if (seconds || parts.length === 0) parts.push(\`\${seconds}s\`);
+  return parts.join(' ');
 }
diff --git a/tests/extra/format-duration.test.js b/tests/extra/format-duration.test.js
new file mode 100644
index 0000000..7573b1b
--- /dev/null
+++ b/tests/extra/format-duration.test.js
@@ -0,0 +1,15 @@
+import assert from 'node:assert/strict';
+import test from 'node:test';
+import { formatDuration } from '../../src/format-duration.js';
+
+test('shows only hours for a whole hour', () => {
+  assert.equal(formatDuration(3600), '1h');
+});
+
+test('skips zero minutes', () => {
+  assert.equal(formatDuration(7205), '2h 5s');
+});
+
+test('returns 0s for negative numbers', () => {
+  assert.equal(formatDuration(-5), '0s');
+});`;

export const SLUGIFY_SPEC = `# Slugify

Implement \`slugify(text)\` in \`src/slugify.js\`.

## Requirements
- Export a named ES module function \`slugify(text)\`.
- Convert the input string to lowercase.
- Trim leading and trailing whitespace.
- Replace spaces and punctuation with single hyphens (\`-\`).
- Collapse consecutive hyphens into a single hyphen.
- Strip leading and trailing hyphens.
- Return \`""\` for empty or whitespace-only strings.

## Examples
- \`slugify("Hello World")\` → \`"hello-world"\`
- \`slugify("  Clean, URLs!! 2026  ")\` → \`"clean-urls-2026"\`
- \`slugify("   ")\` → \`""\`

## Rules
- Only edit files inside \`src/\`.
- Do not add npm dependencies.
- Acceptance tests in \`tests/acceptance/\` are read-only and decide pass or fail.`;

export const SCENARIOS: Readonly<Record<string, readonly ScenarioRound[]>> = {
  slugify: [
    {
      plan: [
        'Read the starter file and the acceptance tests.',
        'Lowercase the text and replace spaces and punctuation with single hyphens.',
        'Strip hyphens from the start and the end.',
        'Return empty text for input that has only spaces.',
      ],
      testWriterSummary: 'Added 2 extra tests in tests/extra/slugify.test.js: an existing slug, and tabs and newlines.',
      passes: [
        {
          attempts: [
            { summary: 'Implemented slugify in src/slugify.js. It lowercases the text and replaces every other character with a hyphen.', passed: false, output: SLUGIFY_TESTS_1 },
            { summary: 'The tests showed hyphens left at both ends. Added a final replace that strips them.', passed: true, output: SLUGIFY_TESTS_2 },
          ],
          findings: [
            { hunter: 'edge', description: 'Input with only punctuation, such as "!!!", may return a single hyphen.', confirmed: false },
          ],
          review: 'All acceptance tests pass. The one reported issue did not reproduce. Ready for approval.',
        },
      ],
      diff: SLUGIFY_DIFF_2,
    },
  ],
  'reverse-words': [
    {
      plan: [
        'Read the starter file and the acceptance tests.',
        'Trim the input and split it into words.',
        'Reverse the words and join them with single spaces.',
        'Return empty text for empty input.',
      ],
      testWriterSummary: 'Added 2 extra tests in tests/extra/reverse-words.test.js: a single word, and tabs and newlines between words.',
      passes: [
        {
          attempts: [
            { summary: 'Implemented reverseWords in src/reverse-words.js. It splits on spaces, reverses the list and joins it again.', passed: false, output: REVERSE_WORDS_TESTS_1 },
            { summary: 'Extra spaces were kept in the output. Now the input is trimmed and split on any run of whitespace.', passed: true, output: REVERSE_WORDS_TESTS_2 },
          ],
          findings: [
            { hunter: 'edge', description: 'Input with only spaces may return spaces instead of empty text.', confirmed: false },
          ],
          review: 'All acceptance tests pass. The one reported issue did not reproduce. Ready for approval.',
        },
      ],
      diff: REVERSE_WORDS_DIFF_2,
    },
  ],
  'mask-email': [
    {
      plan: [
        'Read the starter file and the acceptance tests.',
        'Split the address at the @ sign.',
        'Keep the first letter, add three stars, then add the @ and the domain.',
        'Return empty text when the input is not an email address.',
      ],
      testWriterSummary: 'Added 2 extra tests in tests/extra/mask-email.test.js: a one-letter name and a subdomain.',
      passes: [
        {
          attempts: [
            { summary: 'Implemented maskEmail in src/mask-email.js. It splits at the @ sign and hides everything after the first letter.', passed: true, output: MASK_EMAIL_TESTS_1 },
          ],
          findings: [
            { hunter: 'security', description: 'maskEmail("jane.doe") returns "j***@undefined" instead of empty text.', confirmed: true },
          ],
          review: 'Acceptance tests pass, but one confirmed bug breaks the spec: text without an @ is not rejected. Sending it back to the coder.',
        },
        {
          attempts: [
            { summary: 'Fixed the confirmed bug. Input without a name, an @ or a domain now returns empty text.', passed: true, output: MASK_EMAIL_TESTS_2 },
          ],
          findings: [
            { hunter: 'edge', description: 'An address with two @ signs may show part of the name.', confirmed: false },
          ],
          review: 'The confirmed bug is fixed and all acceptance tests pass. Ready for approval.',
        },
      ],
      diff: MASK_EMAIL_DIFF_2,
    },
  ],
  'format-duration': [
    {
      plan: [
        'Read the starter file and the acceptance tests.',
        'Work out the hours, minutes and seconds.',
        'Join only the parts that are not zero.',
        'Return 0s when every part is zero.',
      ],
      testWriterSummary: 'Added 2 extra tests in tests/extra/format-duration.test.js: a whole hour, and zero minutes between hours and seconds.',
      passes: [
        {
          attempts: [
            { summary: 'Implemented formatDuration in src/format-duration.js. It builds a list of the parts that are not zero and joins them with spaces.', passed: true, output: FORMAT_DURATION_TESTS_1 },
          ],
          findings: [
            { hunter: 'logic', description: '86400 seconds may not show as 24h.', confirmed: false },
          ],
          review: 'All acceptance tests pass. The one reported issue did not reproduce. Ready for approval.',
        },
      ],
      diff: FORMAT_DURATION_DIFF_1,
    },
    {
      plan: [
        'Read the reviewer comment and the current code.',
        'Return 0s for negative numbers before doing any maths.',
        'Add an extra test for negative input.',
      ],
      testWriterSummary: 'Added 1 extra test for negative numbers. There are now 3 extra tests in tests/extra/format-duration.test.js.',
      passes: [
        {
          attempts: [
            { summary: 'Handled the reviewer comment. Zero and negative numbers now return 0s straight away.', passed: true, output: FORMAT_DURATION_TESTS_2 },
          ],
          findings: [
            { hunter: 'edge', description: 'Large negative numbers may still show an hours part.', confirmed: false },
          ],
          review: 'The reviewer comment is handled and all acceptance tests pass. Ready for approval.',
        },
      ],
      diff: FORMAT_DURATION_DIFF_2,
    },
  ],
};

interface ToolCall {
  readonly tool: string;
  readonly path: string;
  readonly delayMs: number;
}

function agentSteps(
  role: AgentRole,
  calls: readonly ToolCall[],
  summary: string,
  tokens: number,
  finishDelayMs: number,
): readonly ScenarioStep[] {
  return [
    { delayMs: 200, type: 'agent.started', agent: role, data: { role } },
    ...calls.map(
      ({ tool, path, delayMs }): ScenarioStep => ({
        delayMs,
        type: 'agent.tool_called',
        agent: role,
        data: { tool, path },
      }),
    ),
    {
      delayMs: finishDelayMs,
      type: 'agent.finished',
      agent: role,
      data: { summary, tokens, tokensPerSecond: 4.8 + (tokens % 8) / 10 },
    },
  ];
}

function statusStep(status: EventDataMap['status.changed']['status']): ScenarioStep {
  return { delayMs: 300, type: 'status.changed', agent: null, data: { status } };
}

/** Lists one round's events in the order the backend pipeline emits them. */
export function buildRoundSteps(taskId: string, round: ScenarioRound): readonly ScenarioStep[] {
  const sourceFile = `src/${taskId}.js`;
  const acceptanceFile = `tests/acceptance/${taskId}.test.js`;
  const steps: ScenarioStep[] = [
    ...agentSteps(
      'lead_plan',
      [
        { tool: 'list_files', path: '.', delayMs: 1500 },
        { tool: 'read_file', path: sourceFile, delayMs: 900 },
        { tool: 'read_file', path: acceptanceFile, delayMs: 700 },
      ],
      JSON.stringify({ plan: round.plan }),
      1843,
      2400,
    ),
    statusStep('testing'),
    ...agentSteps(
      'test_writer',
      [
        { tool: 'read_file', path: acceptanceFile, delayMs: 1200 },
        { tool: 'write_file', path: `tests/extra/${taskId}.test.js`, delayMs: 2800 },
      ],
      round.testWriterSummary,
      2316,
      1300,
    ),
  ];

  for (const pass of round.passes) {
    pass.attempts.forEach((attempt, index) => {
      steps.push(
        statusStep('coding'),
        ...agentSteps(
          'coder',
          [
            { tool: 'read_file', path: sourceFile, delayMs: 1100 },
            { tool: 'write_file', path: sourceFile, delayMs: 3200 },
          ],
          attempt.summary,
          1529 + index * 414,
          1300,
        ),
        statusStep('verifying'),
        {
          delayMs: 2400,
          type: 'tests.finished',
          agent: null,
          data: { passed: attempt.passed, output: attempt.output, attempt: index + 1 },
        },
      );
    });

    steps.push(statusStep('reviewing'));
    HUNTER_ORDER.forEach((hunter, index) => {
      const role: AgentRole = `hunter_${hunter}`;
      const findings = pass.findings.filter((finding) => finding.hunter === hunter);
      steps.push(
        ...agentSteps(
          role,
          [
            { tool: 'read_file', path: sourceFile, delayMs: 900 },
            { tool: 'read_file', path: acceptanceFile, delayMs: 600 },
          ],
          JSON.stringify({ findings: findings.map(({ description }) => ({ description })) }),
          1187 + index * 135,
          1800,
        ),
        ...findings.map(
          (finding): ScenarioStep => ({
            delayMs: 1300,
            type: 'finding.reported',
            agent: role,
            data: finding,
          }),
        ),
      );
    });
    steps.push(
      ...agentSteps('lead_review', [], JSON.stringify({ summary: pass.review }), 962, 2200),
    );
  }

  steps.push(statusStep('awaiting_approval'));
  return steps.map((step) => ({ ...step, delayMs: Math.round(step.delayMs * PACE) }));
}
