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
    // Smaller text and closer headings than usual, so that one page holds it with room to spare for the Mac's own font.
    body: html`<style>h2 { margin-top: 10pt; }</style>
    <div style="font-size: 10pt">
      <h1>Teacher's Helper: how it handles data</h1>
      <p>Version ${version}, made ${made}. A Mac app for one teacher. Its source code is public.</p>

      <h2>What it stores</h2>
      <p>Tasks, checklists and school dates, notes about the school, labs and lab plans, and a list of teaching
        files with an index of the words in them, so that the app can search inside them. This version has no
        student records, and no place meant for them.</p>

      <h2>Where it is kept</h2>
      <p>On the teacher's own Mac; there is no server. The app keeps what she enters in one encrypted file in the
        Mac's Application Support folder, with encrypted recovery copies beside it. Teaching files stay ordinary
        files in a folder she chose, meant for teaching materials and not for student work.</p>

      <h2>Encryption and passcode</h2>
      <p>The data file is encrypted with
        <span style="font-variant-ligatures: no-contextual">AES-256-GCM</span>, a widely used encryption standard.
        Opening the app takes a passcode of at least ${MIN_PASSCODE_LENGTH} characters. A recovery code, shown at
        setup and replaceable in Settings, opens it if the passcode is forgotten. Without the passcode or the
        recovery code, no one can recover the data. The app locks when the Mac sleeps or its screen locks, and when the
        Mac has not been used for a time set in Settings, from 5 to 60 minutes.</p>

      <h2>Backups</h2>
      <p>Encrypted backups, without the teaching files, go to a folder she chose: on the first unlock of each day,
        and on quitting after a change. The app keeps the last one from each of the 30 most recent days that have
        one, and from each of the 12 most recent months that have one. Something she deletes stays in older backups
        and recovery copies until those are gone. Some recovery copies, made before a backup is restored or when the
        data file was damaged, stay until someone deletes them by hand. An older backup still opens with the
        passcode or recovery code it was made with.</p>

      <h2>What is not encrypted</h2>
      <ul>
        <li>Teaching files, and the index of their text.</li>
        <li>A small settings file, with such things as folder places, window size and reminder time.</li>
        <li>An export she makes herself, and any page she saves as a PDF or prints.</li>
        <li>The daily reminder. Sent while the app is unlocked, it can show the title of a task or checklist, and
          the app takes it away when it locks.</li>
      </ul>

      <h2>Network</h2>
      <p>The app makes no network connections, so it has no account, no usage tracking (telemetry) and no update
        check. A web or email link she clicks opens in her browser or mail app. If a folder she chose is synced
        by another service, such as iCloud Drive, that service copies what is in it.</p>

      <h2>Claude</h2>
      <p>Claude is an online AI service from the company Anthropic. This version sends it nothing and has no way
        to. A later version is planned to make request files, which the teacher hands to Claude herself. They
        would hold what she types or pastes about a lesson, such as its topic, class length, groups, equipment and
        budget, along with teaching materials and topic labels. The app will not put student records in them.
        This page will be updated when that version comes.</p>
    </div>`,
  };
}
