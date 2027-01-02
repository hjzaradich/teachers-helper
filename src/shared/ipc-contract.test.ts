import { expect, it } from 'vitest';
import { INVOKE_CHANNELS, type IpcInvoke } from './ipc-contract';

// A name that IpcInvoke does not have is a type error here.
const STUDENT_CHANNELS: (keyof IpcInvoke)[] = [
  'classes:list', 'classes:get', 'classes:create', 'classes:schoolOk', 'classes:rename', 'classes:delete', 'classes:addStudents', 'classes:removeStudent', 'classes:setGrid', 'classes:setSeat', 'classes:printCodes', 'practice:status', 'practice:load', 'practice:remove', 'students:list', 'students:get', 'students:update', 'students:delete', 'students:timeline', 'students:deleteAll', 'tags:list', 'tags:save', 'tags:delete', 'notes:add', 'notes:update', 'notes:delete', 'notes:getDraft', 'notes:setDraft', 'notes:search', 'notes:unnoticed', 'notes:setUnnoticedDays', 'contacts:save', 'contacts:delete',
  'capture:state', 'capture:close', 'capture:fit', 'capture:read', 'capture:save', 'capture:undo', 'capture:setShortcut',
  'classView:enter', 'classView:current', 'classView:leave', 'classView:pick', 'classView:makeGroups', 'classView:timer', 'classView:getPrivate', 'classView:setPrivate',
  'rubrics:list', 'rubrics:save', 'rubrics:delete', 'rubrics:accept', 'assignments:list', 'assignments:create', 'assignments:update', 'assignments:delete', 'scores:get', 'scores:setLevel', 'scores:setStatus', 'scores:setLate', 'scores:saveComment', 'scores:deleteComment', 'scores:setFinal', 'scores:cameUp', 'scores:printSlips', 'scores:exportCsv', 'comments:list', 'comments:save', 'comments:delete', 'comments:fromUse',
  'samples:list', 'samples:add', 'samples:setThumb', 'samples:thumb', 'samples:bytes', 'samples:update', 'samples:delete', 'samples:readHeic',
  'conference:list', 'conference:get', 'conference:draft', 'conference:draftMissing', 'conference:refresh', 'conference:save', 'conference:setApproved', 'conference:print',
];

it('lets the preload pass every channel of the student tools', () => {
  expect(STUDENT_CHANNELS.filter((channel) => !INVOKE_CHANNELS[channel])).toEqual([]);
  expect(new Set(STUDENT_CHANNELS).size).toBe(86);
});

it('lets no window set the shortcut with the other settings', () => {
  // A type error if the patch takes it: only capture:setShortcut may, which tries it first.
  // @ts-expect-error: the shortcut is not part of the patch
  const patch: IpcInvoke['settings:update'][0] = { shortcut: 'Alt+N' };
  expect(patch).toBeDefined();
});
