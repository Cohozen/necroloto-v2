import { clerkSetup } from '@clerk/testing/playwright';

/** Fetches a Clerk testing token so sign-ins bypass the dev instance's bot protection. */
export default async function globalSetup() {
    await clerkSetup();
}
