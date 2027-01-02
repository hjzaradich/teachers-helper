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
    body: html`<style>h1 { margin-bottom: 4pt; } h2 { margin: 7pt 0 2pt; font-size: 11pt; } p { margin: 2pt 0; } ul { margin: 2pt 0; }</style>
    <div style="font-size: 8.7pt; line-height: 1.3">
      <h1>Teacher's Helper: how it handles data</h1>
      <p>Version ${version}, made ${made}. A Mac app for one teacher. Its source code is public.</p>

      <h2>What it stores</h2>
      <p>About students: their names and how to say them, a code for each student, their classes and seats, the notes the
        teacher writes, scores and comments, family contacts, conference sheets, pictures or PDFs of their work, tasks
        about them, which students to keep apart, the last groups with their roles, and who has been picked in class. No
        field is for health, accommodations or discipline, and the app asks her to leave these out where she writes a note
        or a family contact. Before her first class of real students she has to confirm that her school allows it.</p>
      <p>For teaching: tasks, checklists, school dates and notes, labs, rubrics, and a list of teaching files and the
        words in them, lesson outlines, questions, and requests to Claude with their drafts.</p>

      <h2>Where it is kept</h2>
      <p>On the teacher's own Mac; there is no server. The app keeps what she enters in one encrypted file in the
        Mac's Application Support folder, with encrypted recovery copies beside it. Each picture or PDF of student work
        is an encrypted file of its own, with its own key, next to the data file. The file it was made from stays where it
        was. Teaching files stay ordinary files in a folder she chose, meant for teaching materials and not for student
        work.</p>

      <h2>Encryption and passcode</h2>
      <p>The data file and the files of student work are encrypted with
        <span style="font-variant-ligatures: no-contextual">AES-256-GCM</span>, a widely used encryption standard.
        Opening the app takes a passcode of at least ${MIN_PASSCODE_LENGTH} characters. A recovery code, shown at
        setup and replaceable in Settings, opens it if the passcode is forgotten. Without the passcode or the
        recovery code, no one can recover the data. “Someone may know my passcode” in Settings makes new keys: the old
        passcode and recovery code then open only backups and copies made before. The app locks when the Mac sleeps, its screen
        locks, or it has not been used for 5 to 60 minutes, as she sets.</p>

      <h2>Backups</h2>
      <p>Encrypted backups, without the teaching files, go to a folder she chose: on the first unlock of each day,
        and on quitting after a change. The files of student work are in the folder TH-attachments there, once for all
        backups. The app keeps the last one from each of the 30 most recent days that have one, and from each of the
        12 most recent months that have one. An older backup still opens with the passcode or recovery code it was made
        with.</p>

      <h2>Deleting</h2>
      <p>“Delete all student data” in Settings deletes every student, all that is kept about them, and the older copies on
        the Mac. A task not linked to a student stays, even with a name typed in it. Older backups keep the data until they
        are deleted, unless she ticks that those in the backup folder go too. Anything else she deletes stays in older backups and recovery copies until those are gone. Recovery copies made
        before a backup is restored or when the data file was damaged do not go by themselves: “Delete all student data”
        clears them, and so does “Someone may know my passcode” with “Delete those backups too” ticked.</p>

      <h2>What is not encrypted</h2>
      <ul>
        <li>An export she makes herself. It holds everything, with the student records and student work.</li>
        <li>Any page she saves as a PDF or prints, and a file of scores she saves for a spreadsheet.</li>
        <li>Teaching files, the index of their text, and a small settings file with folder places, reminder time and the like.</li>
        <li>Requests to Claude and its answers, in the hand-off folder, until each is answered and decided, or removed. After restoring a backup she may have to clear older ones there herself.</li>
        <li>The daily reminder: it can show the title of a task or checklist, and the app takes it away when it locks.</li>
      </ul>

      <h2>Network and dictation</h2>
      <p>The app makes no network connections, so it has no account, no usage tracking (telemetry) and no update
        check. A web or email link she clicks opens in her browser or mail app. If a folder she chose is synced
        by another service, such as iCloud Drive, that service copies what is in it. The app records no sound. If she
        dictates a note, macOS turns her speech into text: on the Mac itself if it has Apple silicon, while on a Mac with
        an Intel processor macOS may send the audio to Apple.</p>

      <h2>Claude</h2>
      <p>Claude is an online AI service from the company Anthropic, used with the teacher's own account. The app itself sends
        nothing to it. For a draft, such as a lab, the app writes a request file and she hands it to Claude. It holds what she
        types in the form, the text of teaching files she chooses or such a file itself, an outline she wants slides from, and
        topic labels she ticks. She is shown all of it first. The app puts no student record in a request, and the part that
        makes requests does not read them. What she types and which files she chooses is up to her; the forms ask her to leave
        students out. What Anthropic may do with a request depends on her plan and her privacy settings there, such as
        “Help Improve our AI models”.</p>
    </div>`,
  };
}
