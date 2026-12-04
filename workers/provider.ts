import { environment, type ServerEnvironment } from "@/lib/server/environment";
import { runProviderJob, type ProviderJobKey } from "@/lib/server/provider-jobs";
import { clearExpiredProviderJobs } from "@/lib/server/routes/local-provider";

export default {
  async queue(batch: { messages: { body: ProviderJobKey; ack(): void; retry(): void }[] }, env: ServerEnvironment) {
    await Promise.all(batch.messages.map(async (message) => {
      try {
        await environment.run(env, () => runProviderJob(message.body));
        message.ack();
      } catch {
        message.retry();
      }
    }));
  },
  async scheduled(_event: unknown, env: ServerEnvironment) {
    await environment.run(env, clearExpiredProviderJobs);
  },
};
