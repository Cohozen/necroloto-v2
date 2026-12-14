import { createClerkClient } from '@clerk/backend';
import {
    CanActivate,
    ExecutionContext,
    ForbiddenException,
    Injectable,
    Logger,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth.types';

/**
 * Allows only global admins (manage the celebrity catalog, etc.).
 *
 * Primary path: read the `admin` role from the verified Clerk JWT claims — add
 * `{"metadata": "{{user.public_metadata}}"}` to the Clerk session token so
 * `public_metadata.roles` rides along (no per-request Clerk API call).
 *
 * Fallback: if the claim is absent and CLERK_SECRET_KEY is set, look the user
 * up via the Clerk backend API and read publicMetadata.roles.
 *
 * Must run after ClerkAuthGuard (which populates `request.viewer`).
 */
@Injectable()
export class AdminGuard implements CanActivate {
    private readonly logger = new Logger('AdminGuard');

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const { viewer } = context.switchToHttp().getRequest<AuthenticatedRequest>();
        if (viewer.hasAdminClaim) return true;

        const secretKey = process.env.CLERK_SECRET_KEY;
        if (secretKey) {
            try {
                const clerk = createClerkClient({ secretKey });
                const user = await clerk.users.getUser(viewer.clerkId);
                const roles = (user.publicMetadata?.roles ?? []) as unknown;
                if (Array.isArray(roles) && roles.includes('admin')) return true;
            } catch (error) {
                // Refused either way; logged so a Clerk outage is not mistaken for a missing role.
                this.logger.warn(`Clerk role lookup failed: ${(error as Error).message}`);
            }
        }

        throw new ForbiddenException('Admin role required');
    }
}
