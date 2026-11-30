import type { UserSegment } from "./user-management-dashboard";

export type UsersScope = "all" | "renewal" | "invites" | "announcements";

export interface HomeNavigationOptions {
  usersScope?: UsersScope;
  userSegment?: UserSegment;
  focus?: string;
}

export type HomeNavigate = (page: "traffic" | "servers" | "nodes" | "forwarding" | "users" | "packages" | "subscribeFiles" | "account", options?: HomeNavigationOptions) => void;
