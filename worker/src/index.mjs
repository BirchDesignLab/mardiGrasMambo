import { handleReport } from "./handle.mjs";

export default {
  fetch(request, env) {
    return handleReport(request, env, { fetch });
  },
};
