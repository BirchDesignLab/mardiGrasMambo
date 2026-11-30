// One-off, 11-30-26: takes "Not official" out of the project board's description and readme, after
// the developer's call to drop the label everywhere. organize-board.mjs carries the same change, so
// a rerun of it does not bring the words back.
// Needs the board owner's token: GH_TOKEN=$(gh auth token --user BirchDesignLab) node <this file>
import { execFileSync } from "node:child_process";

const gql = (query, vars = {}) => {
  const args = ["api", "graphql", "-f", `query=${query}`];
  for (const [k, v] of Object.entries(vars)) args.push("-f", `${k}=${v}`);
  return JSON.parse(execFileSync("gh", args, { encoding: "utf8" })).data;
};

const { user } = gql(`{ user(login: "BirchDesignLab") { projectV2(number: 6) { id readme shortDescription } } }`);
const p = user.projectV2;
const clean = (s) => s.replace(/ ?Not official\./g, "").replace(/It is not official\. /g, "");
const readme = clean(p.readme ?? "");
const d = clean(p.shortDescription ?? "");
if (readme === p.readme && d === p.shortDescription) {
  console.log("nothing to change");
} else {
  gql(`mutation($p: ID!, $r: String!, $d: String!) { updateProjectV2(input: { projectId: $p, readme: $r, shortDescription: $d }) { clientMutationId } }`, { p: p.id, r: readme, d });
  console.log("board description and readme updated");
}
