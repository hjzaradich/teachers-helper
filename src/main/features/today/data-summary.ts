// One page for whoever approves apps at a school: what the app keeps, where, and what leaves the Mac.
// Every sentence has to be true of the build it ships with, so a change in how the app treats data
// belongs here too.
import { MIN_PASSCODE_LENGTH } from '../../../shared/passcode';
import { html } from '../../printing/html';
import type { PrintDoc } from '../../printing/printer';

export function dataSummary({ version, date }: { version: string; date: string }): PrintDoc {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const made = new Date(year, month - 1, day).toLocaleDateString('en-US', { dateStyle: 'long' });
  return {
    title: "Teacher's Helper data handling",
    // A size down from the usual, so that one page holds it with room to spare for the Mac's own font.
    body: html`<div style="font-size: 10pt">
      <h1>Teacher's Helper: how it handles data</h1>
      <p>Version ${version}, made ${made}. A Mac app for one teacher. Its source code is public.</p>

      <h2>What it stores</h2>
      <p>Tasks, checklists and school dates, notes about the school, labs and lab plans, and a list of teaching
        files with an index of their text for searching. This version has no student records, and no place
        meant for them.</p>

      <h2>Where it is kept</h2>
      <p>On this Mac, with no server. The app keeps what the teacher enters in one encrypted file in the Mac's
        Application Support folder.
        Teaching files stay ordinary files in a folder the teacher chose, which is meant for teaching
        materials and not for student work.</p>

      <h2>Encryption and passcode</h2>
      <p>The data file is encrypted with <span style="font-variant-ligatures: no-contextual">AES-256-GCM</span>. Opening the app takes a passcode of at least
        ${MIN_PASSCODE_LENGTH} characters. A recovery code, shown at setup and replaceable in Settings, opens it if
        the passcode is forgotten. Without the passcode or the recovery code, no one can recover the data.</p>
      <p>The app locks itself when the Mac sleeps or its screen locks, and when the Mac has not been used for a
        time set in Settings, from 5 to 60 minutes.</p>

      <h2>Backups</h2>
      <p>Encrypted backups go to a folder the teacher chose: one on the first unlock of each day, and one on
        quitting after a change. They do not include teaching files. An older backup still opens with the
        passcode or recovery code it was made with.</p>

      <h2>What is not encrypted</h2>
      <ul>
        <li>Teaching files.</li>
        <li>The index of their text that the app keeps for searching.</li>
        <li>A small settings file, with such things as folder places, window size and reminder time.</li>
        <li>An export the teacher makes herself, and any page she saves as a PDF or prints.</li>
        <li>The daily reminder: while the app is unlocked, the Mac's notification can show the title of a task
          or checklist.</li>
      </ul>

      <h2>Network</h2>
      <p>The app makes no network connections, so it has no account, no telemetry and no update check. A web or
        email link the teacher clicks will open in her browser or mail app. If a folder she chose is synced by
        another service, such as iCloud Drive, that service copies what is in it.</p>

      <h2>Claude</h2>
      <p>The Claude hand-off is not in this version. When it comes, each request will be a file the teacher
        hands to Claude herself, holding teaching topics, class length, equipment, budget and materials she
        picks, and no student information.</p>
</div>`,
  };
}
