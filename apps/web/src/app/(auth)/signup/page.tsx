import { redirect } from "next/navigation";

/** Accounts are created by signing in with GitHub. Old links land on the sign-in page. */
export default function SignupPage() {
  redirect("/login");
}
