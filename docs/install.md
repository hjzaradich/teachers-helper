# Installing Teacher's Helper

These steps put Teacher's Helper on your Mac. They take a few minutes.

## What you need

A Mac with macOS 13 (Ventura) or later.

To check:

1. Click the Apple menu at the top left of your screen.
2. Choose **About This Mac**.
3. Look for the macOS name and version number. It must be 13 or higher.

## Where to get it

Open the Releases page:

<https://github.com/hjzaradich/teachers-helper/releases>

The newest version is at the top. Its files are listed under **Assets**. You may need to click **Assets** to see them.

Ignore the two files called **Source code**. If there is no `.dmg` file yet, wait half an hour and reload the page.

## Which file to download

1. Click the Apple menu and choose **About This Mac**.
2. If you see **Chip: Apple**, download the file that ends in `arm64.dmg`.
3. If you see **Processor: Intel**, download the file that ends in `x64.dmg`.

## Install

1. Open your **Downloads** folder.
2. Double-click the `.dmg` file you downloaded.
3. A window opens. Drag **Teacher's Helper** onto the **Applications** folder.
4. Close the window.

## First open

Your Mac will warn you the first time. This is expected. It happens because the app is not registered with Apple.

1. Open your **Applications** folder.
2. Double-click **Teacher's Helper**.
3. A warning appears. Click **Done** (older versions of macOS say **Cancel**). Do not click **Move to Trash**.
4. Click the Apple menu and choose **System Settings**.
5. Click **Privacy & Security**.
6. Scroll down to **Security**.
7. Next to the message about Teacher's Helper, click **Open Anyway**.
8. A second warning may appear. Click **Open Anyway** again, then type the password you use to log in to your Mac.

The **Open Anyway** button only stays for about an hour. If you do not see it, double-click the app again, then go back to step 4.

You only need to do this once for each version you install.

## If that does not work

Try this:

1. Open **Terminal**. It is in **Applications**, inside **Utilities**.
2. Copy the line below, paste it into Terminal, and press Return.

   ```
   xattr -cr "/Applications/Teacher's Helper.app"
   ```

3. Nothing may appear. That is normal.
4. Open Teacher's Helper again.

If it still does not open, ask the person who helps you with this app to put a copy on a USB stick. Then drag the app from the stick into your **Applications** folder.

## The first time it opens

1. Choose a passcode of at least 6 characters, type it again and click **Continue**.
2. The app shows your **recovery code**. Click **Print**, or write the code down, and keep it somewhere safe. If you forget your passcode, this code is the only way back to your data.
3. Tick **I have printed or written down this code** and click **Continue**.
4. Check the folders the app will use. **Load a practice class of made-up students** is ticked, so that you have something to try things on. You can remove it later in **Settings**. Then click **Finish**.

## The Documents question

Your Mac may ask if Teacher's Helper can use your **Documents** folder. Choose **Allow**. The app keeps its backup copies there.

If you chose **Don't Allow**, the app cannot make backups there. To change it:

1. Click the Apple menu and choose **System Settings**.
2. Click **Privacy & Security**, then **Files and Folders**.
3. Find **Teacher's Helper** and turn on **Documents**.
4. Quit the app and open it again.

If this happens before you have finished setting up, the app starts over and shows a new recovery code. Throw away the first one.

Your Mac may ask again after you install a newer version. Choose **Allow** again.

## Adding the Claude skill

The Claude skill teaches Claude how to answer requests from Teacher's Helper. You add it once, to your own Claude account. The app works without it.

The app uses the skill from a later version on. Until your app can ask Claude for drafts, there is nothing to do with the skill.

If you added the skill when you tried the Claude part, you can go on using it. You only need to add it again if the person who helps you says that it has changed.

### Get the file

1. Open the Releases page, as above.
2. If **claude-skill.zip** or **teachers-helper-skill.zip** is in your **Downloads** folder from an earlier time, move it to the Trash.
3. Under **Assets**, download **claude-skill.zip**. If it is not there, this version has no skill, and you can skip this part.
4. Open your **Downloads** folder.
5. If you see **claude-skill.zip**, double-click it. If your Mac has already opened it, you do not need to.
6. You now have **teachers-helper-skill.zip**. This is the file for Claude. Do not open it.

If you opened **teachers-helper-skill.zip** too, and have a folder called **teachers-helper**, download **claude-skill.zip** again.

### Add it to Claude

1. Open the Claude app on your Mac and sign in. If you only use Claude in a web browser, get the Mac app from <https://claude.com/download>. Claude can only reach a folder on your Mac through the app.
2. If an older **teachers-helper** is in your list of skills, remove it first.
3. Click **Plugins** in the sidebar. Click **Add**, then **Upload skill**. If you do not see that, choose **Upload plugin**.
   If your sidebar says **Customize** instead: click it, then **Skills**, the **+** button, **Create skill** and **Upload a skill**.
4. Choose **teachers-helper-skill.zip**.
5. Check that **teachers-helper** is in your list and turned on.

If Claude says that code execution or file creation is off, open **Settings**, then **Capabilities**, and turn on **Code execution and file creation**. It may be called **Create and edit files**.

### Check your privacy setting

Claude Free, Pro and Max plans have a setting that lets your chats be used to improve Claude. To check it:

1. In Claude, open **Settings**, then **Privacy**.
2. Find **Help Improve our AI models**.
3. Turn it off if you do not want your chats used this way.

If you do not see this setting, your plan may not have it. Whatever you choose, do not give Claude anything about your students.

## Installing a newer version

1. Quit the app. Click its icon in the menu bar at the top of the screen and choose **Quit**. If there is no icon there, click the app, then press the **Command** and **Q** keys together.
2. Download the newer file, as above.
3. Open it and drag **Teacher's Helper** onto **Applications**.
4. Choose **Replace**.
5. Open the app. Follow **First open** again if your Mac warns you.

Your data is not touched.

## Where your data lives

Your data stays on your Mac. It is not inside the app, so replacing the app keeps it.

- The main data file is in your Library folder, at `Library/Application Support/Teacher's Helper`.
- Your backup copies and your **Library**, the folder with your courses, units and teaching files, are in **Documents**, in the folder **Teacher's Helper**, unless you chose other folders.

At first, your backups are on the same Mac as your data. If the Mac is lost or breaks, both can be gone. To be safe, choose a folder somewhere else:

1. In the app, choose **Settings**.
2. Under **Folders**, click **Change…** next to **Backups**.
3. Pick a folder on an external drive, or one that is synced, such as iCloud Drive.

Backups are encrypted, and open only with the passcode or recovery code you had when they were made. Choose a passcode that is hard to guess, and do not use it anywhere else.

If you copy a single backup by hand, a folder whose name starts with `TH-backup`, copy the folder `TH-attachments` beside it too, and keep the two side by side. It holds the pictures and PDFs of student work, and without it they are missing when you restore that backup.

Also check that your Mac encrypts its own disk. This protects everything on it if the Mac is lost:

1. Click the Apple menu and choose **System Settings**.
2. Click **Privacy & Security**, then **FileVault**.
3. If it is off, turn it on. Keep the key it gives you somewhere safe, away from the Mac.

## If you keep your library in iCloud

The library folder, with your courses and units, can be in iCloud Drive if your Mac has macOS 14 (Sonoma) or later. On macOS 13, keep it in a folder that is not in iCloud, because there the app cannot see files that iCloud has moved off the Mac.

## Removing the app

1. Quit the app.
2. Open **Applications**.
3. Drag **Teacher's Helper** to the Trash.

Your data stays on your Mac. If you also want to erase your data, first move the **Library** folder out of **Documents**, **Teacher's Helper**, because it holds your teaching files. Then delete the two folders named above. This cannot be undone. To find the first one, open Finder, click the **Go** menu, choose **Go to Folder**, and type `~/Library/Application Support`.
