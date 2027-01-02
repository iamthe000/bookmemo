// 依存なしのスモークテスト。
// 本体はブラウザ前提なので、純粋ロジック（状態判定・取り込み時の
// 正規化・エスケープ）を切り出して実行し、あわせて画面とスクリプトの
// つながり（参照ファイル / onclick の関数）を確認する。
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const script = read('src/script.js');
const html = read('index.html');

// 本体スクリプトが構文エラーなくパースできる
new vm.Script(script);

// index.html が参照するローカルファイルが実在する
const localRefs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((ref) => !/^(https?:)?\/\//.test(ref));
assert.ok(localRefs.length > 0, 'no local refs found in index.html');
for (const ref of localRefs) {
    assert.ok(fs.existsSync(path.join(root, ref)), `missing file referenced by index.html: ${ref}`);
}

// 画面の onclick が呼ぶ関数がスクリプトに定義されている
const handlers = [...html.matchAll(/onclick="([A-Za-z_$][\w$]*)\(/g)].map((m) => m[1]);
assert.ok(handlers.length > 0, 'no inline handlers found');
for (const name of new Set(handlers)) {
    assert.ok(new RegExp(`function ${name}\\b`).test(script),
        `handler ${name} is not defined in src/script.js`);
}

// 純粋ロジックを切り出して実行する
function extract(startMarker, endMarker) {
    const start = script.indexOf(startMarker);
    assert.notStrictEqual(start, -1, `not found: ${startMarker}`);
    const end = script.indexOf(endMarker, start);
    assert.notStrictEqual(end, -1, `not found: ${endMarker}`);
    return script.slice(start, end);
}

const code = [
    extract('const canonicalHeaders', 'function authorCounts'),
    extract('function isRead', 'function initials'),
    extract('function normalizeHeader', 'async function handleImportFile'),
    '({ esc, n, splitNames, isRead, isNow, isStack, statusClass, displayStatus, normalize })',
].join('\n');
const { esc, n, splitNames, isRead, isNow, isStack, statusClass, displayStatus, normalize } =
    vm.runInNewContext(code);

// HTMLエスケープ
assert.strictEqual(esc('<a href="x">&\''), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
assert.strictEqual(esc(null), '');

// 数値化（カンマ入り・不正値）
assert.strictEqual(n('1,234'), 1234);
assert.strictEqual(n('abc'), 0);

// 作者名の分割と重複除去
assert.strictEqual(JSON.stringify(splitNames('著者A、著者B, 著者A')),
    JSON.stringify(['著者A', '著者B']));

// 状態判定（status 文字列でも statusId でも）
assert.strictEqual(isRead({ status: '既読' }), true);
assert.strictEqual(isRead({ statusId: 'kdk' }), true);
assert.strictEqual(isNow({ status: '読み中' }), true);
assert.strictEqual(isStack({ status: '積読' }), true);
assert.strictEqual(statusClass({ status: '読了' }), 'read');
assert.strictEqual(displayStatus({ statusId: 'now' }), '読み中');
assert.strictEqual(displayStatus({ status: '既読', statusId: 'now' }), '既読');

// 取り込み行の正規化（見出しの別名を吸収する）
const book = normalize({ '書名': ' テスト本 ', '著者': '著者A', '再読回数': '2', '状態': '既読' }, 7);
assert.strictEqual(book.title, 'テスト本');
assert.strictEqual(book.author, '著者A');
assert.strictEqual(book.repetition, 2);
assert.strictEqual(book.status, '既読');
assert.strictEqual(book.id, '7');

console.log('bookmemo smoke tests passed');
