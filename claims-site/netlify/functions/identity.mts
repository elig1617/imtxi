// Netlify Identity events: every new account is a "client" unless its email is
// listed in the ADJUSTER_EMAILS / ADMIN_EMAILS environment variables.
// Roles ride in the login token, so a role change applies on the user's next
// login or token refresh, not immediately.
import type { UserSignupEvent } from "@netlify/functions";

const listed = (name: string, email: string) =>
  (Netlify.env.get(name) ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).includes(email);

export default {
  userSignup(event: UserSignupEvent) {
    const email = (event.user.email ?? "").toLowerCase();
    const role = listed("ADMIN_EMAILS", email) ? "admin" : listed("ADJUSTER_EMAILS", email) ? "adjuster" : "client";
    return { user: { ...event.user, appMetadata: { ...event.user.appMetadata, roles: [role] } } };
  },
};
