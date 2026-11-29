import type { UserSegment } from "./user-management-dashboard";

export interface HomeNavigationOptions {
  usersScope?: "all" | "renewal" | "invites";
  userSegment?: UserSegment;
  focus?: string;
}

export type HomeNavigate = (page: "traffic" | "servers" | "nodes" | "forwarding" | "users" | "packages" | "subscribeFiles" | "account", options?: HomeNavigationOptions) => void;
