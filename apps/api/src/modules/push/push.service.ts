import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import * as webpush from 'web-push';
import { PrismaService } from '../../prisma/prisma.service';
import type { SubscribeDto } from './dto/subscribe.dto';
import {
    MAX_PUSH_SUBSCRIPTIONS_PER_USER,
    PUSH_ENDPOINT_PATTERN,
    PUSH_SEND_TIMEOUT_MS,
} from './push.constants';

const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY ?? '';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY ?? '';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT ?? 'mailto:contact@necroloto.app';

/** Notification payload delivered to the service worker (`push` event). */
export interface PushPayload {
    title: string;
    body: string;
    url?: string;
    data?: Record<string, unknown>;
}

/**
 * Web Push delivery. Stores browser subscriptions and pushes notifications to
 * them via VAPID. **No-op when VAPID keys are absent** (keeps the app deployable
 * without push config, like ADMIN_CLERK_IDS). Dead endpoints (404/410) are
 * pruned on send.
 */
@Injectable()
export class PushService implements OnModuleInit {
    private readonly logger = new Logger('Push');
    private enabled = false;

    constructor(private prisma: PrismaService) {}

    onModuleInit(): void {
        if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
            this.logger.warn('VAPID keys missing — web push is disabled.');
            return;
        }
        webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
        this.enabled = true;
    }

    /** The VAPID public key the browser needs to subscribe (empty when disabled). */
    getPublicKey(): { publicKey: string } {
        return { publicKey: VAPID_PUBLIC_KEY };
    }

    /**
     * Stores (or refreshes) a browser subscription for the current user. An
     * endpoint already stored moves to the caller: it is the same browser signed
     * into another account. Only the newest devices of a player are kept.
     */
    async subscribe(userId: string | null, dto: SubscribeDto, userAgent?: string): Promise<void> {
        if (!userId) return;
        await this.prisma.pushSubscription.upsert({
            where: { endpoint: dto.endpoint },
            create: {
                userId,
                endpoint: dto.endpoint,
                p256dh: dto.keys.p256dh,
                auth: dto.keys.auth,
                userAgent,
            },
            update: { userId, p256dh: dto.keys.p256dh, auth: dto.keys.auth, userAgent },
        });
        const overflow = await this.prisma.pushSubscription.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            skip: MAX_PUSH_SUBSCRIPTIONS_PER_USER,
            select: { id: true },
        });
        if (overflow.length > 0) {
            await this.prisma.pushSubscription.deleteMany({
                where: { id: { in: overflow.map((sub) => sub.id) } },
            });
        }
    }

    /** Removes a subscription by endpoint (ownership enforced via the user). */
    async unsubscribe(userId: string | null, endpoint: string): Promise<void> {
        if (!userId) return;
        await this.prisma.pushSubscription.deleteMany({ where: { endpoint, userId } });
    }

    /**
     * Pushes a notification to every subscription of the given users. Best-effort
     * and fire-and-forget: each send is isolated, and gone endpoints (404/410)
     * are pruned. Never throws — a push failure must not break the caller.
     */
    async sendToUsers(userIds: string[], payload: PushPayload): Promise<void> {
        if (!this.enabled || userIds.length === 0) return;
        try {
            const stored = await this.prisma.pushSubscription.findMany({
                where: { userId: { in: userIds } },
            });
            // Rows stored before the endpoint allowlist: never POST to them, drop them.
            const outside = stored.filter((sub) => !PUSH_ENDPOINT_PATTERN.test(sub.endpoint));
            if (outside.length > 0) {
                await this.prisma.pushSubscription.deleteMany({
                    where: { id: { in: outside.map((sub) => sub.id) } },
                });
            }
            const subs = stored.filter((sub) => PUSH_ENDPOINT_PATTERN.test(sub.endpoint));
            if (subs.length === 0) return;

            const body = JSON.stringify(payload);
            const stale: string[] = [];
            await Promise.all(
                subs.map(async (sub) => {
                    try {
                        await webpush.sendNotification(
                            {
                                endpoint: sub.endpoint,
                                keys: { p256dh: sub.p256dh, auth: sub.auth },
                            },
                            body,
                            { timeout: PUSH_SEND_TIMEOUT_MS },
                        );
                    } catch (error) {
                        const { statusCode, body } = error as {
                            statusCode?: number;
                            body?: string;
                        };
                        if (statusCode === 404 || statusCode === 410) {
                            stale.push(sub.endpoint);
                        } else {
                            this.logger.warn(
                                // The endpoint is a bearer capability: log its service only.
                                `push send failed (${statusCode ?? '?'}) for ${new URL(sub.endpoint).origin}: ${body ?? (error as Error).message}`,
                            );
                        }
                    }
                }),
            );

            if (stale.length > 0) {
                await this.prisma.pushSubscription.deleteMany({
                    where: { endpoint: { in: stale } },
                });
            }
        } catch (error) {
            this.logger.error('sendToUsers failed', error as Error);
        }
    }

    /**
     * Sends a test push to the current user's own devices. Returns how many
     * subscriptions were targeted so the caller can tell the user whether a
     * device was actually registered.
     */
    async sendTest(userId: string | null): Promise<{ enabled: boolean; subscriptions: number }> {
        if (!userId) return { enabled: this.enabled, subscriptions: 0 };

        const subscriptions = await this.prisma.pushSubscription.count({ where: { userId } });
        await this.sendToUsers([userId], {
            title: 'Notification de test 🔔',
            body: 'Si vous voyez ceci, les notifications push fonctionnent !',
            url: '/notifications',
        });
        return { enabled: this.enabled, subscriptions };
    }
}
