# Adding Google sign-in (optional)

Email and password login works without any setup. These steps add a "Sign in with Google" button next to it.

Before turning it on, add Google back to the privacy page: what Google tells us (name, email, account number), and the short-lived cookie used while signing in.

You need a Google account. Google doesn't charge for this kind of login.

## 1. Tell Google about the site

1. Open <https://console.cloud.google.com/auth/overview> and sign in.
2. If it asks for a project, create one. Call it `MeetHalfway`.
3. Click **Get started** and fill in:
   - App name: `MeetHalfway`
   - User support email: people see this address when they sign in, so pick one you don't mind sharing
   - Audience: **External**
   - Contact email: where Google writes to you

## 2. Get the two values

1. Open **Clients**, then **Create client**.
2. Application type: **Web application**.
3. Under **Authorized redirect URIs**, add exactly:

   ```
   http://localhost:5173/auth/google/callback
   ```

4. Click **Create**. Copy the **Client ID** and the **Client secret** now. Google shows the full secret only once.

## 3. Put them in the site

1. In the project folder, copy `.env.example` and name the copy `.env`.
2. Open `.env` in Notepad and paste the two values after `GOOGLE_CLIENT_ID=` and `GOOGLE_CLIENT_SECRET=`. Save.
3. Restart the site and open <http://localhost:5173/login>. Use `localhost`, not `127.0.0.1` or the Wi-Fi address.

**The secret is like a password.** Don't send it to anyone, put it in a chat or upload `.env`. If it leaks, make a new one under **Clients** and delete the old one.

## When the site goes online

1. Set `PUBLIC_URL` to the real address, such as `https://example.com`, with no slash at the end. Set the two Google values in the host's settings page.
2. In **Branding**, add your domain, and links to your home page, `/privacy` and `/terms`.
3. In **Clients**, add `https://example.com/auth/google/callback` to the redirect URIs.
4. In **Audience**, click **Publish app**. Google may check the site before it shows your app's name and logo to everyone.

## If it doesn't work

- **redirect_uri_mismatch:** the address in Google's list must match exactly. A change there can take from 5 minutes to a few hours.
- **No Google button, or "Google sign-in is not set up":** `.env` is missing a value, the site was not restarted, or you opened it at a different address from `PUBLIC_URL`.
- **On your phone over Wi-Fi:** Google refuses addresses like `http://192.168…`, so Google sign-in on a phone works only once the site is online.
