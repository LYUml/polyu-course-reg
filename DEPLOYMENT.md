# Deploy PolyU Course Reg

[Project home](README.md) · [Plan a subject](#build-or-edit-a-plan) · [Run a saved plan](#run-a-saved-plan) · [Offline tests](#development)

This is a local Chrome extension. You need Chrome 116 or newer on a desktop computer. No server, API key or developer account is required. Use it only where permitted by the university. **Official mode can submit real changes.** Start in Mock.

## Option A — Install a build

Download **polyu-course-reg-0.11.4.zip** from [Releases](https://github.com/LYUml/polyu-course-reg/releases/tag/v0.11.4). Extract the ZIP into a folder you intend to keep. The folder should contain `manifest.json`, `worker.js`, `content.js` and `index.html`. GitHub's automatic source archives need the build step below.

## Option B — Build from source

Install Git and Node.js 24 or newer with npm. In PowerShell, Terminal or a Linux shell, run the following commands. If PowerShell blocks npm scripts, substitute `npm.cmd` for `npm`.

```sh
git clone https://github.com/LYUml/polyu-course-reg.git
cd polyu-course-reg
npm ci
npm run build
```

The extension is in `dist/`. The repository root and `public/` are incomplete builds.

## Load and verify

1. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the extracted folder or `dist/`.
2. Pin **PolyU Course Reg** from Chrome's Extensions menu. Open a fresh [eStudent](https://www38.polyu.edu.hk/eStudent/) tab and sign in yourself. Click the extension icon.
3. On Home select **Mock** and **Manual**. Open Mock Subject Registration during an available rehearsal period. Check the semester and open Basic Search.
4. Search for a subject, select a group and its components, then click **Save to plan**. Verify the plan matches your choices. For a first run choose **Manage → After all steps match → Stop at the cart**. Check the Mock label before pressing **Run**, then compare the cart with the plan. A rehearsal leaves the official timetable unchanged.

## Updates, removal and troubleshooting

- Export your plans before updating. Close the panel outside a registration session. Replace the extracted build in the same folder, or run `git pull --ff-only`, `npm ci` and `npm run build` from the source directory.
- Click **Reload** on the extension card, reopen eStudent and check the version and plans. If Chrome reports a missing manifest, select the folder containing the built manifest directly.
- If the panel cannot see eStudent, check the extension's site access for www38.polyu.edu.hk and open a fresh tab outside an active registration or queue. Check **Activity** before repeating any action.
- To uninstall, cancel scheduled runs, export plans and choose **Remove** on the extension card. Keep exported JSON private.

## Run a saved plan

1. Choose your saved plan or click **Import plan** and open the JSON file from **Export plan** in Mock. Check the term, original classes, targets, backups and waitlist preferences. Import saves a local copy. It never starts a run or grants permission to submit.
2. Sign in to [eStudent](https://www38.polyu.edu.hk/eStudent/) in one tab. Home and **Personal Checklist** start in **Mock** for rehearsal. Select **Official** to use Subject Registration. The selected Official button is red with white text. On the semester and Basic Search pages the panel follows the page’s mode.
3. Select **Manual** to start immediately or **Scheduled** to set a time. Both options work in Mock and Official. Check the target under **Run**, then click **Run** once. To review each submission yourself, first choose **Manage → After all steps match → Review in eStudent**. You can also choose **Stop at the cart**.
4. Check **Activity**. The panel follows the visible registration link, selects the matching semester and processes steps in order. It checks availability and the original registration again. A skipped step, an unrelated pending change or a mismatch stops automatic submission. Check eStudent before restarting.

With **Confirm exact matches**, both Manual and Scheduled runs click **Confirm** once after verifying every prepared action, subject, group and component against Preview. The confirmation form must match the mode you chose. New consent choices require manual review.

With **Seats only**, both Mock and Official require an open group and a positive vacancy count for every selected component before adding a subject. Both auto-confirm exact matches even when Preview says **Yes** under **Waitlist available if no vacancy**. The seat check does not reserve a place. If the last seat goes before eStudent processes Confirm, eStudent may put you on the waitlist. Check the result in Activity and on the receipt. See the university’s [Add Subject guide](https://www.polyu.edu.hk/ar/docdrive/polyu-students/subj-reg/04_Add_Subject.pdf).

**Mock completed** means eStudent completed the rehearsal. Mock changes do not affect your official timetable. **Official receipt found** in Activity requires a reference number and matching registered rows. Keep the reference number and check your timetable. If the result is unclear, check registration history and the waitlist before doing anything else. The panel never retries Confirm.

## Schedule a run in Mock or Official

[Official in light mode](docs/official-light.png) · [Official in dark mode](docs/official-dark.png)

1. Select **Scheduled**. The target stays the same. Check the **Mock** or **Official** label, plan steps, backups and waitlist settings.
2. Enter a future **Start time (HKT)** down to the second and click **Run**. Official suggests the opening time if Personal Checklist shows a matching future period. You can change it or set a time without visiting Checklist. Mock uses its own time. eStudent controls access and may decline an early start.
3. Leave the side panel open with that eStudent tab active, your computer awake and its clock synchronized. The countdown runs locally. **Cancel scheduled run** disarms it. Closing the panel, leaving the tab or changing the plan also cancels the schedule. A reminder or imported JSON cannot arm it.

At the selected time the panel rechecks the active page and saved plan. A delay of a minute or more cancels a missed start. If eStudent queues a scheduled run at entry, the panel waits for the site to admit you in that tab, without refreshing or repeating a click. Use **Stop** in Activity to cancel while waiting. Check the final receipt and your timetable. Browser scheduling, access gates and server delays can affect timing.

## Build or edit a plan

<img alt="Subjects and groups from Basic Search" src="docs/results.png" width="250"> <img alt="Pick a tutorial by time" src="docs/classes.png" width="250"> <img alt="Add and Change blocks with ordered backups" src="docs/plan.png" width="250">

The examples use fictional classes. See the [saved class editor](docs/edit.png), [dark theme](docs/dark-plan.png) and [full-height results](docs/tall-results.png).

- **Add subject**. In Mock Basic Search, type at least three characters or click **Search**. Official requires an explicit search. **Show eStudent results** collects all pages of the current search and returns to the original page. The list includes only subjects with an enabled **+** and an open group. It excludes registered, in-cart and waitlisted subjects. Choose a group and one class of each type, then click **Save to plan**.
- **Change class**. Choose a registered subject, then an available group and components. **Save change** records **From** and **To**. Switching tutorials within a group is valid. The runner checks the original class and approval status, then follows the university’s [Change Class workflow](https://www.polyu.edu.hk/ar/docdrive/polyu-students/subj-reg/06_Change_Class_Subject_Group_or_Subject_Component.pdf). It never drops a class or joins a waitlist to switch.
- **Priority**. Drag steps or use the arrows. Open a step and choose **Find another class** to add a ranked backup. The panel checks first choices for clashes. Check your existing timetable separately. Use **Export plan** to save a copy.
- **Availability**. Under **Manage**, choose whether to skip an unavailable addition or pause after trying its backups. An unavailable change always pauses. **Accept waitlist if offered** is off by default. Enabling it can put a full preferred group ahead of an open backup. Check [Academic Registry FAQs 19 and 20](https://support.ar.polyu.edu.hk/portal/en/kb/subregistration/add-subjects) for eligibility.
- **Older plans**. A `*` allows any eligible group. An empty component list requires one unambiguous row per type. Use exact groups and components for automatic Preview.

## If a run pauses

- Check **Activity** and the cart before restarting. Chrome keeps the latest run in session storage when you close and reopen the panel. After a page replacement, the panel checks its connection and reattaches if needed. It never replays a click after a lost reply. **Stop** prevents later actions but cannot recall a click already sent.
- If the first step is a Change and the matching component screen is open, **Continue plan** can resume from that group. The original registration and approval status must still match, the saved first choice must be available and the website’s checkboxes must be clear.
- Manual runs pause at a queue. Expired sessions, a closed registration page, external queues or interruptions during course selection require your review. Stay in the same tab and follow eStudent’s instructions. The extension never refreshes a queue, keeps a session alive or monitors vacancies.

For reminders, open **Personal Checklist**, choose **Reminder → Use Checklist time**, verify Hong Kong time and click **Set reminder**. Chrome must be running with notifications enabled. Reminders five minutes before and at the assigned time do not start a run. Follow [PolyU preparation guidance](https://www.polyu.edu.hk/ar/students-in-taught-programmes/registration-information/subject-registration/preparation-for-subject-registration/) and [Academic Registry rules](https://support.ar.polyu.edu.hk/portal/en/kb/articles/rules-on-the-estudent-for-subject-registration).

## Privacy and testing

The extension operates on the active top-level page under `https://www38.polyu.edu.hk/eStudent/`. Plans and reminders stay in this Chrome profile. The extension stores no credentials and has no analytics endpoint. Keep exported plans and personal screenshots private.

Version 0.7.0 completed a class change on the real Mock site from Home through the university’s receipt. Official reuses that flow. Version 0.11.1 labels the two targets Mock and Official. Both offer Manual and Scheduled with one Run button. Offline Chromium checks cover mode selection, custom times, cancellation, Home and Checklist starts, queue admission, a single submission and receipt matching on sample pages. The authenticated Subject Registration forms and their exact destinations remain unverified. If eStudent differs, review and finish on the site.

## Development

Use Node.js 24+ with npm. On Windows, use `npm.cmd` if PowerShell blocks `npm.ps1`.

```sh
npm ci
npm run build
npm test
npx playwright install chromium --no-shell
npm run e2e
npm run visual
npm run benchmark
```

Browser tests use temporary offline Chromium profiles with fictional data. The visual suite checks narrow and tall side panels. To compare unpacked builds, run `npm run benchmark -- path/to/old-build dist`. The benchmark reports the median of nine local runs after warm-up, with a simulated 20 ms search delay. These results cannot predict university server speed or admission order.

Related public projects reviewed for context include [AutoClass](https://github.com/Michalai0/AutoClass) and [PolyUAddDropToolkit](https://github.com/Marco129/PolyUAddDropToolkit). No third-party registration scripts are loaded. Bundled package notices are included in the build.
