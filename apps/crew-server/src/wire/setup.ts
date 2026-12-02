// Setup's Claude step: Weemuu's own Claude sign-in, and the team's (CREW_AGENT_USER's) when set.
import { userInfo } from "node:os";
import type { Config } from "../config.ts";
import { agentClaude, agentEnv, asAgentUser, sudoTestAsync, teamInstallLine } from "../runs/agent-user.ts";
import { parseVersion } from "../runs/claude-cli.ts";
import { checkClaude, clearClaudeRefused, NO_CREDENTIALS, teamRun, type ClaudeStatus } from "../setup/claude.ts";
import { createClaudeSetup, teamStatus, type ClaudeSetup, type ClaudeTeam } from "../setup/claude-setup.ts";

export function wireClaudeSetup(o: { config: Config; setup: { claude: (fresh?: boolean) => Promise<ClaudeStatus> } }): { claudeSetup: ClaudeSetup; claudeTeam: ClaudeTeam | null } {
  const { config, setup } = o;
  const claudeSetup = createClaudeSetup({ check: () => setup.claude(true), onSignedIn: clearClaudeRefused });
  // The team's sign-in: the same flow as the agent user (CREW_AGENT_USER), through the sudo route a
  // run takes, with a clean env built from nothing (its own HOME, where the sign-in is kept).
  const user = config.agentUser;
  if (!user) return { claudeSetup, claudeTeam: null };
  const env: Record<string, string> = { ...agentEnv({ env: process.env, crewUrl: "", user }), BROWSER: "/usr/bin/false" };
  delete env.CREW_URL;
  const run = teamRun(user, env);
  const check = () => checkClaude(run, "claude", { creds: NO_CREDENTIALS, who: "team" });
  const team = createClaudeSetup({
    check,
    onSignedIn: () => clearClaudeRefused("team"),
    env,
    command: (args) => asAgentUser(user, user.claude ?? "claude", args, env),
    terminalLine: (host) => `ssh -t ${userInfo().username}@${host} sudo -u ${user.name} -H ${user.claude ?? "claude"}`,
  });
  // Whether it's installed: `test -x` as that user (its sudoers line allows test), never more.
  const status = () =>
    teamStatus({
      user: user.name,
      claude: agentClaude(user),
      test: sudoTestAsync,
      check,
      version: async () => parseVersion((await run("claude", ["--version"])).stdout)?.join(".") ?? null,
      installLine: teamInstallLine(user),
    });
  return { claudeSetup, claudeTeam: { status, login: team.login, code: team.code } };
}
