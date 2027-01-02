# The stores' review accounts

Apple's and Google's reviewers need an account they can open with an address and a password. The phone app asks for a password on **Continue with email** only when the address typed is one of these accounts. Everyone else is sent a link.

There are two accounts, because Apple's reviewer tries deleting one:

| Account | Holds |
| --- | --- |
| The full one | 5 decks, 54 notes in them with at least 40 due, connections, 2 pages and weeks of revision |
| The spare, for deleting | 1 deck and 3 notes |

## How the app knows them

`EXPO_PUBLIC_STORE_REVIEWERS` holds the SHA-256 of each address, with commas between. The app hashes the address typed and compares. Without the setting, no address is asked for a password.

The setting is in the app's code for anyone who unpacks it. A hash hides an address only if nobody can guess it, so **put random letters in each address**, as in `review-k7m2x9@memorylab.co`, and never write the address in this repository or an issue.

Someone who found an address out would see a password field, and no more without the password:

- Trying passwords gains them nothing new. Firebase's sign-in already takes tries for any address, from anyone, and slows them down after a few.
- With the password too, they could read and change made-up notes, use AI as that account, and delete it. Change the password, or make the account again.

## Make the accounts

The owner approves this, as it writes to the live services. Do steps 1 to 3 for each account.

1. **Choose the address and a password.** The password is typed on a phone, so use four or more random words with hyphens. Keep both in the password manager. The address needs no mailbox.

2. **Make the account in Firebase, already verified.** A password sign-in needs a verified address. Firebase's console can't mark one as verified, so use [Cloud Shell](https://shell.cloud.google.com), signed in to Google as an owner of the Firebase project. `read` keeps both out of the shell's history:

   ```bash
   read -r EMAIL
   read -rs PASSWORD
   curl -sS -X POST "https://identitytoolkit.googleapis.com/v1/projects/<Firebase project ID>/accounts" \
     -H "Authorization: Bearer $(gcloud auth print-access-token)" \
     -H "x-goog-user-project: <Firebase project ID>" \
     -H "Content-Type: application/json" \
     -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"emailVerified\":true}"
   ```

   It answers with the account's `localId`. To undo it, delete the user in Firebase's console, under Authentication > Users.

3. **Hash the address,** in lower case:

   ```bash
   read -r EMAIL
   printf %s "$EMAIL" | tr '[:upper:]' '[:lower:]' | shasum -a 256 | cut -d ' ' -f 1
   ```

4. **Put both hashes in the `production` settings,** from `ux/mobileapp`. **Do this before the store build,** which takes the setting in as it is made. An update can bring a later change to an installed build. Set it in `preview` too to try it there first.

   ```bash
   npx eas-cli@latest env:set production --name EXPO_PUBLIC_STORE_REVIEWERS --value <hash>,<hash> --visibility plaintext
   ```

5. **Fill them,** as below.

## Fill an account, or bring it up to date

From `ux/mobileapp`, in a checkout where `npm ci` has run. `env:exec` gives the tool the same settings as the build:

```bash
read -r REVIEWER_EMAIL
read -rs REVIEWER_PASSWORD
export REVIEWER_EMAIL REVIEWER_PASSWORD
npx eas-cli@latest env:exec production 'cd ../.. && npm run store-reviewer --workspace=ux/storage'
unset REVIEWER_PASSWORD
```

For the spare account, end the command with `-- --spare'`.

It signs in, saves the notes through the app's own sync, reads them back as a phone would, and prints what the account holds. It refuses an address that isn't in the setting, and an account that holds only notes it didn't make. Where connections are turned on, the content API also reads each new note with AI, which costs a little.

**Run it again at any time.** It adds the days of revision since the last run, tops the notes due up to 40, and puts back what a reviewer deleted or changed. It leaves the notes a reviewer wrote. Nothing is written if nothing is missing.

- **Run it on the day of each submission,** then sign in on a phone as the reviewer would.
- **While a review is open, run it every day,** or Home's streak and This week empty out: they count only recent days. Everything else lasts. Left alone for two months, the account still has notes due in every deck.
- **Once the spare account is deleted,** make it again with the same address. The setting needs no change.

Before running it on the live service, try a change to the tool on the content API and a Firebase Auth emulator on your own computer. Set `EXPO_PUBLIC_CONTENT_API_URL`, `EXPO_PUBLIC_FIREBASE_AUTH_URL`, `EXPO_PUBLIC_FIREBASE_API_KEY` and `EXPO_PUBLIC_STORE_REVIEWERS` yourself, and run the `npm` command without `env:exec`.
