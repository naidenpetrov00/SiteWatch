import Axios from "axios";

import { env } from "@/config/env";

export const api = Axios.create({
  baseURL: env.API_URL,
});

api.interceptors.response.use(
  (response) => response.data,
  (error: unknown) => {
    console.log(
      "API request failed",
      Axios.isAxiosError(error)
        ? {
            method: error.config?.method,
            status: error.response?.status,
            code: error.code,
          }
        : undefined,
    );
    return Promise.reject(error);
  },
);

