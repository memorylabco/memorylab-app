# Releasing the mobile app

How a version of the phone app goes from `main` to the App Store and Google Play. Installing test builds, update channels and email links are in [mobile-device-builds.md](mobile-device-builds.md).

Run every command from `ux/mobileapp`, in a checkout where `npm ci` has run. **The owner approves each build for the stores, each submission and each release.**

## Update or new version

A change that is only JavaScript can reach installed apps as an EAS Update, without the stores. Anything that touches native code needs a new version. [mobile-device-builds.md](mobile-device-builds.md#update-or-build) says which is which.

Use an update to fix a fault or improve what is there. Put a new feature in a new version, because Apple's guideline 2.5.2 doesn't let an app download code that adds one.

## Versions

- **The version people see** is `version` in `app.json`. Raise it in a pull request before the build, with `version` in `package.json` and the `ux/mobileapp` entry of `package-lock.json` to match. Write the version's release notes in `docs/release-notes/mobile-<version>.md` in the same pull request.
- **The build number** is kept by EAS, which raises it for every production build (`appVersionSource: remote` and `autoIncrement` in `eas.json`). Never set it by hand.
- **Raising the version doesn't change the runtime version,** because the fingerprint leaves version numbers out. So an update can reach two versions of the app at once when their native code is the same. Check that it works on both.

## Once, before the first release

1. Create the app in App Store Connect and in Play Console.
2. Put the app's Apple ID, the number on its App Information page in App Store Connect, in `eas.json`. Without it, `eas submit` tries to create the app itself. `internal` sends Android builds to internal testing:

   ```json
   "submit": {
     "production": {
       "ios": { "ascAppId": "<Apple ID>" },
       "android": { "track": "internal" }
     }
   }
   ```

3. Give EAS a way to upload. Both keys are the owner's to create:
   - **Apple:** `npx eas-cli@latest credentials --platform ios` sets up an App Store Connect API key.
   - **Google:** add a service account key on the app's Credentials page at expo.dev. Without one, the owner downloads the `.aab` from the build's page at expo.dev and uploads it in Play Console.
4. Have the owner run the first production build for iPhone, or be there for it. EAS asks for their Apple sign-in to make the store's certificate and profile.
5. Add the people who will try the builds: an internal testing group in TestFlight, and a tester list for internal testing in Play Console, which gives a link each tester opens once.
6. After the first upload to Google, add Play App Signing's keys to Google and Firebase, or Google sign-in and emailed links fail in the version Play delivers. Google signs new apps with up to three keys, listed on the Play app signing page. For **each key**:
   - Make an Android OAuth client in Google for `co.memorylab.app` with the key's SHA-1.
   - Add that client's ID to the allowed client IDs of Firebase's Google provider.
   - Give Firebase the key's SHA-256, which [emailed links](mobile-device-builds.md#email-sign-in-links) need.
7. Run a closed test on Google, which Google reviews. Managed publishing, which holds an approved release back, can't be used for an app that isn't available yet, and Google recommends a closed test first. A personal account made after 13 November 2023 also needs 12 testers opted in for 14 days in a row, and then has to apply for production. Someone in the internal test has to leave it before they can join the closed one.
8. Turn on managed publishing in Publishing overview. **If it won't turn on, don't send the production release for review:** it would go public as soon as Google approved it.

### How the first release differs

The first release is part of the switch to web app v2, so it follows that plan, [mono#196](https://github.com/memorylabco/mono/issues/196), and shares its milestone, `2.0.0`:

- **In step 1,** check that every issue blocking [mono#78](https://github.com/memorylabco/mono/issues/78) is closed, in place of the milestone. [mono#89](https://github.com/memorylabco/mono/issues/89) can stay open for Play's signing keys alone, which exist only after the first upload. Finish it before step 4. There is no earlier release to list migrations since.
- **In step 3,** there is no earlier version to update over.
- **After step 4, stop.** Both stores hold the approved app until mono#196 reaches its step 10. Only then do step 5 here.
- **In step 5,** leave the milestone open. The switch still has work in it.

## 1. Check it is ready

- The version's milestone in `memorylabco/mono`, named like `mobile-1.1.0`, has no open issues. The first release [has none](#how-the-first-release-differs).
- The content API in production has everything this version calls. If not, it is deployed first.
- CI passed on the commit to ship:

  ```
  gh run list --workflow ci.yml --commit <full commit SHA>
  ```

- `Phone app opens` passes. It tries the app on an Android emulator only, and runs on `main` as it is at that moment, so check that the run's commit is the one to ship:

  ```
  gh workflow run phone-app.yml --ref main
  ```

- The `production` settings are right: the content API's address is `https://sync.memorylab.co/api`, and the sign-in values, `EXPO_PUBLIC_EMAIL_LINK_URL` and `EXPO_PUBLIC_STORE_REVIEWERS` are set.

  ```
  npx eas-cli@latest env:list production
  ```

- New database migrations are known, because nobody can go back past one:

  ```
  git log --oneline <last release's tag>..<commit> -- ../storage/drizzle
  ```

- The store text, screenshots and privacy answers still match what the app does. A new kind of data collected, a new permission or a new company that receives data can change the privacy answers in both stores, and the privacy policy.

## 2. Build

From a clean checkout of the commit to ship:

```
npx eas-cli@latest build --profile production --platform all
```

EAS makes an `.ipa` for Apple and an `.aab` for Google. Neither installs from a link, so they are tried through the stores. This lists each build's ID, build number and commit, which the next steps need:

```
npx eas-cli@latest build:list --build-profile production --limit 2
```

## 3. Try the store builds

```
npx eas-cli@latest submit --profile production --platform ios --id <build id>
npx eas-cli@latest submit --profile production --platform android --id <build id>
```

These send the builds to the testers only. The iPhone build shows in TestFlight after Apple has processed it, usually in 10 to 15 minutes. Google's goes to internal testing.

On an iPhone, an iPad and an Android phone, each installed from its store:

- Sign in with Apple (on the iPhone and iPad), Google and an emailed link, and with the review account.
- Update over the version people have now. Its notes, and any not yet synced, are still there.
- Write a note offline, go back online, and see it in the web app.
- Dictate, revise a few notes, ask Study AI, and take a quiz.
- Turn the reminder on, and see it arrive.
- Delete a spare account.

Try the build you will submit. If a fault is found, fix it on `main` and start again from step 1.

## 4. Submit, with the release held

**Apple,** in App Store Connect:

1. Add a version with the new number, and write **What's New in this Version**. The first release has its version page already, and no What's New.
2. Choose the build.
3. [Bring the review account up to date](store-review-accounts.md#fill-an-account-or-bring-it-up-to-date), and check that it opens and has notes due. Update the notes for the reviewer with anything new.
4. Under App Store Version Release, choose **Manually release this version**.
5. For an update, choose phased release, which sends it to phones with automatic updates over 7 days. Anyone can still download it by hand from the first day.
6. Add for Review, then Submit for Review.

It is approved when it says **Pending Developer Release**.

**Google,** in Play Console:

1. Check that **managed publishing is on,** in Publishing overview.
2. Create a production release, add the tested build from the library, and write the release notes, 500 characters at most.
3. For an update, set a rollout percentage, such as 20%. The first release can't have one.
4. In Publishing overview, Send for review.

It is approved when it is under **Changes ready to publish**.

## 5. Release

Only with the owner's approval for that release. An installed version can't be called back.

1. **Apple:** Release This Version. It can take up to 24 hours to show.
2. **Google:** Publish changes, in Publishing overview. Raise the percentage over the next days, up to 100%: Google takes no new release while one is part way. Managed publishing doesn't hold back the step to 100%.
3. Install it from each store, sign in and sync a note.
4. Tag the commit that was built, and add the release notes. `--latest=false` leaves GitHub's Latest label to the web app:

   ```
   gh release create mobile-v<version> --target <full commit SHA> --title "Mobile <version>" --notes-file ../../docs/release-notes/mobile-<version>.md --latest=false
   ```

5. Close the version's milestone in `memorylabco/mono`, except after the first release.

## If something is wrong after the release

Neither store can put people back on an earlier version.

| Fault | What to do |
| --- | --- |
| In JavaScript | Publish an update to `production`, as [mobile-device-builds.md](mobile-device-builds.md#publish-an-update) says. Try it on `preview` first |
| In native code | Fix it, raise the version and start again. Ask Apple for an expedited review if the fault is critical |
| Serious, with no fix yet | Stop more people getting it, as below. Installed apps keep running |

- **Apple:** pausing the phased release stops automatic updates only. To stop new downloads, use Remove App From Sale, under Pricing and Availability. That ends the phased release for good, and people who had the app can still download it again.
- **Google:** Manage rollout, then Halt rollout, at any percentage. New people then get the version before. A first release can't be halted: turn managed publishing off and unpublish the app instead.

Whichever it is:

- **Never publish an older update or build over a newer database.** The older code can't open it. [mobile-device-builds.md](mobile-device-builds.md#publish-an-update) says why.
- **An update takes two starts.** A phone downloads it the next time the app opens, and runs it the time after.
