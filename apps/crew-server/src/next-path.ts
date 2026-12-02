// Where to go after signing in (step 14, change 5: "Sign in keeps the link"). The page sends
// the address it was on; the server answers with it only when it is a path on this site, by the
// one rule the web app uses too (@workforce/shared/site-path): checked before and after the URL
// parser normalises it, so "/.//evil.example" can't become "//evil.example".
import { sitePath } from "@workforce/shared/site-path";

export const safeNext = (raw: unknown): string | null => sitePath(raw);
