---
name: review
description: Check a change before it counts as done: does it do what the task asked, safely and simply?
---

# Review

1. Read the task's done-when lines, then the diff.
2. Check each line is met, with a test or a run you can point to.
3. Look for what breaks: errors, missing tests, secrets, anything outside the task.
4. Check the house rule: a changed pattern has its design system and docs updated in the same change, and docs that are out of date are gone.
5. Say what you found plainly: what is fine, what must change, and why.
