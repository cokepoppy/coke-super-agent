import test from 'node:test';
import assert from 'node:assert/strict';
import { missingProjectContextReply, requiresProjectContext } from './project-context-guard.ts';

test('recognizes explicit requests to retrieve project-scoped saved context', () => {
  assert.equal(requiresProjectContext('请读取保存的项目偏好和工作区背景。'), true);
  assert.equal(requiresProjectContext('Read the saved project memory and summarize the browser login notes.'), true);
  assert.equal(requiresProjectContext('恢复之前记录的项目工作区背景。'), true);
});

test('does not treat a general explanation or a prohibition as a retrieval request', () => {
  assert.equal(requiresProjectContext('解释一下项目记忆功能的设计思路。'), false);
  assert.equal(requiresProjectContext('不要读取项目记忆，只解释它的用途。'), false);
  assert.equal(requiresProjectContext('Please do not read the project notes.'), false);
  assert.equal(requiresProjectContext('只调用 computer_terminal。禁止 Browser、Desktop、project context 或其他工具。创建文件后读取文件内容并核验。'), false);
});

test('uses a clear no-tool response when no unique project was selected', () => {
  const reply = missingProjectContextReply();
  assert.match(reply, /无法唯一确定/);
  assert.match(reply, /没有读取任何项目专属记忆/);
  assert.match(reply, /没有启动桌面、浏览器或终端工具/);
  assert.match(reply, /项目名称或该项目的路由关键词/);
});
