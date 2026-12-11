// CI: the name a check files its report under (ci-out/report-<name>.md). The phone check is
// "phone"; the job that builds with every flag on sets REPORT=flags so the two do not overwrite
// each other's section of the pull request comment.
export function reportName(env) {
  const name = env.REPORT || "phone";
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`REPORT must be a plain lowercase word, got "${name}"`);
  return name;
}
