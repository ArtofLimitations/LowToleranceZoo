import assert from 'node:assert/strict';
import { createBoardScriptObject, scriptMixins } from './object-functions.js';

const mixinName = 'board-script-test-mixin';
delete scriptMixins[mixinName];

const boardObject = createBoardScriptObject(7, `@Board 7
@mixin ${mixinName}
#let $ready = true
@endmixin
:receive
#end`);

assert.equal(boardObject.id, 'board-7');
assert.equal(boardObject.scope, 'board');
assert.equal(boardObject.name, 'Board 7');
assert.equal(boardObject.scriptTargetName, 'board');
assert.equal(boardObject.labels[':receive'][0], 1);
assert.equal(boardObject.resting, false);
assert.ok(scriptMixins[mixinName]);
for (const property of ['layer', 'x', 'y', 'sprite']) {
    assert.equal(Object.hasOwn(boardObject, property), false);
}

assert.equal(createBoardScriptObject(8), null);

const scrollObject = createBoardScriptObject(9, `@Object
#end
:touch
[
This is a scrollbox.

Spaces  inside a line remain.
!gotolabel;This is a link.
]
#end
:gotolabel
[
This is another scrollbox!
It contains more text.
]
#end`);

assert.equal(scrollObject.name, 'Object');
assert.equal(scrollObject.labels[':touch'][0], 2);
assert.equal(scrollObject.labels[':gotolabel'][0], 4);
assert.deepEqual(scrollObject.script[2], {
    type: 'scroll',
    lines: [
        { type: 'text', text: 'This is a scrollbox.' },
        { type: 'text', text: '' },
        { type: 'text', text: 'Spaces  inside a line remain.' },
        { type: 'link', target: 'gotolabel', text: 'This is a link.' },
    ],
    blocking: true,
});
assert.deepEqual(scrollObject.script[4].lines, [
    { type: 'text', text: 'This is another scrollbox!' },
    { type: 'text', text: 'It contains more text.' },
]);

delete scriptMixins[mixinName];
console.log('Board script object tests passed.');
