import { defineAppSetup } from "@slidev/types";

export default defineAppSetup(({ app }) => {
  app.config.globalProperties.$env = {
    baseUrl: import.meta.env.VITE_BASE_URL || "http://localhost:3000",
    startTime: import.meta.env.VITE_START_TIME || "14:00",
    endTime: import.meta.env.VITE_END_TIME || "17:00",
  };
});
