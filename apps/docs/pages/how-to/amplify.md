---
title: Host a site on AWS Amplify
summary: Give Weemuu an AWS key that only reads Amplify, starts a build and adds a domain. It follows each merge's build, asks you when one fails, and helps you put the site on its own address.
kind: how-to
order: 30
verified: 0.2.0-rc.72
covers:
  - apps/crew-server/src/connections/amplify.ts
  - apps/crew-server/src/lean/amplify.ts
  - apps/crew-server/src/lean/amplify-routes.ts
  - apps/web/src/connections-amplify.ts
  - apps/web/src/connections-view.ts
  - apps/web/src/hosting-picker.ts
  - apps/web/src/hosting-view.ts
---

When a project's site is built by AWS Amplify, Weemuu can follow it: after you say **Ship** and the pull request is merged, it waits for Amplify's build, tells you if it fails, and checks the site live once it is deployed.

The key is Weemuu's own. No Weemuu ever sees it or uses it. Weemuu reads Amplify with it by itself, and changes something on Amplify (a new build, a new domain) only when you press the button that says so on a card.

## Make the IAM user and connect it

You need an AWS account that can make IAM users, and the Amplify app that builds your site. It takes about ten minutes. Open **Set up › Connections** and press **AWS Amplify** first: the panel shows the policy, and **Open IAM users** opens the AWS page for step 1.

### 1. Make the user

1. In the AWS console, open **IAM**, then **Users**, and press **Create user**.
2. Name it, for example `weemuu-amplify`.
3. Leave console access off. Weemuu never signs in to the console. It only calls Amplify with a key.
4. Press **Next**.

### 2. Give it the policy

1. Under permissions, choose **Attach policies directly**, then press **Create policy**. It opens in a new tab.
2. Choose **JSON**. Delete what is there, and paste the policy. **Copy the policy** in Weemuu's panel copies it. It is exactly this:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "WeemuuAmplify",
      "Effect": "Allow",
      "Action": [
        "amplify:ListApps",
        "amplify:GetApp",
        "amplify:ListBranches",
        "amplify:GetBranch",
        "amplify:ListJobs",
        "amplify:GetJob",
        "amplify:ListDomainAssociations",
        "amplify:GetDomainAssociation",
        "amplify:StartJob",
        "amplify:CreateDomainAssociation"
      ],
      "Resource": "*"
    }
  ]
}
```

3. Press **Next**. Name the policy, for example `WeemuuAmplify`, and press **Create policy**.
4. Go back to the tab where you make the user. Refresh the list of policies, search for `WeemuuAmplify`, and tick it. Give the user nothing else.
5. Press **Next**, then **Create user**.

### 3. Make an access key

1. Open the new user, and its **Security credentials** tab.
2. Under **Access keys**, press **Create access key**.
3. For the use case, choose **Application running outside AWS**, or **Other**. Both make the same kind of key. Press **Next**, then **Create access key**.
4. Copy the **Access key ID** and the **Secret access key**. AWS shows the secret only this once. The key ID starts with AKIA, such as `AKIAIOSFODNN7EXAMPLE`.

Paste the two parts straight into Weemuu, in the next step. Don't keep the secret in a note or a chat.

### 4. Find the region

Open the Amplify console and your app. The region is at the top right, such as *Europe (Stockholm)*. The address of the page has its code too, such as `eu-north-1`.

### 5. Add the key to Weemuu

1. In the **AWS Amplify** panel, under **The key**, paste the **Access key ID** and the **Secret access key**.
2. Pick the **Region** your Amplify apps are in. It starts at Europe (Stockholm). Weemuu sees the apps of this region only.
3. Press **Test and save**. Weemuu asks Amplify for its apps, and the row says what it sees, such as *Sees 2 apps: earnestio-app (example-org/earnestio-app, main)*.

The secret is never shown again, to you or to anyone. To test the key again later, open the row and press **Test**.

If it doesn't work:

- *That's a temporary key*: you pasted a key that starts with ASIA. Make an access key for the IAM user, as in step 3.
- *AWS says this key may not do that*: the user is missing the policy, or has a different one. Attach the policy from step 2, then press **Test** again.
- It works, but sees no apps: check the region.

### 6. Connect a codebase

Next, on the project's page, press **Connect to Amplify** on the codebase's **Hosting** line. See [Connect a codebase](#connect-a-codebase). To put the site on its own address, see [Put the site on its own address](#put-the-site-on-its-own-address).

## What each permission is for

Weemuu only reads Amplify, by itself. The last two change something, and Weemuu does them only when you press the button on a card.

| Permission | What Weemuu does with it |
| --- | --- |
| `amplify:ListApps`, `amplify:GetApp` | Finds the Amplify app that builds a codebase's repo. **Test** lists the apps. |
| `amplify:ListBranches`, `amplify:GetBranch` | Finds the branch the app builds, and its address. |
| `amplify:ListJobs`, `amplify:GetJob` | Follows the build after a merge, and reads the last lines of a failed build's log. |
| `amplify:ListDomainAssociations`, `amplify:GetDomainAssociation` | Shows each custom domain, its status, and the DNS records still to add. |
| `amplify:StartJob` | **Build again**, on a failed build's card. Only on your answer. |
| `amplify:CreateDomainAssociation` | **Add app.example.org to Amplify**, on a For you card. Only on your answer. |

The key can't delete an app, change its settings, or touch anything outside Amplify.

## Connect a codebase

On the project's page, each codebase has a **Hosting** line:

- With no key: *Not on AWS Amplify, as far as Weemuu knows.* and **Connect AWS Amplify ›**, which opens the panel above.
- When an Amplify app builds that repo: its name, branch and address, and **Connect to Amplify**. Press it to let Weemuu follow that app.
- Once connected: *AWS Amplify · earnestio-app · main →* its address, and each custom domain with its status, such as *app.example.org (Available)*. A domain still waiting for DNS lists the records to add.

Only you see the Hosting line.

## After Ship

When a task is merged into a connected repo, its page says *Merged; waiting for Amplify to start the build*, then *Deploying on Amplify (build 12 running)*. When the build succeeds, the Tester checks the site live, as for any other site.

If the build fails, you get a question card, *Amplify couldn't build EAR-1*, with the last lines of the build's log:

- **Send back to** the Weemuu who built it: the task goes back to build, with the log.
- **Build again**: Weemuu asks Amplify to build the branch again and follows that build.
- **Leave it for now**: nothing happens, and the card doesn't come back.

If Amplify starts no build within 30 minutes of the merge, the card says *Amplify didn't build EAR-1*. Only you answer these cards; the Tech Lead never answers them for you.

## Put the site on its own address

When the task's brief names an address, such as app.example.org, and it doesn't answer yet, the For you card offers **Add app.example.org to Amplify**. Press it and Weemuu adds the domain to the Amplify app. The next card lists the DNS records to add at your DNS provider, with their name, type and value. It checks every minute and closes by itself once Amplify says the domain is available and the address answers. Then the Tester checks the site live.

If the domain is in Amplify already for another address, the card says what to change in the Amplify console instead.

## Change or take back the key

The key stays with Weemuu. It is sealed on Weemuu's server, and no Weemuu ever sees it or uses it. Still, change it now and then, and at once if you think someone else saw it.

To change it:

1. In AWS IAM, open the user's **Security credentials** and press **Create access key** again. A user can have two keys, so the old one keeps working meanwhile.
2. In Weemuu, open the **AWS Amplify** row. Under **Change the key**, paste both parts of the new key and press **Test and save**.
3. Once the row says what it sees, go back to AWS. On the old key, choose **Deactivate**, then **Delete**.

When a key stops working, the section is called **Replace the key** instead.

To take it back:

- In AWS IAM, deactivate or delete the user's access key. Weemuu can't reach Amplify from that moment.
- In Weemuu, open the **AWS Amplify** row, press **Remove AWS Amplify**, then **Yes, remove it**.

Do both if you stop using Amplify with Weemuu. Deleting the IAM user also takes back its keys.
