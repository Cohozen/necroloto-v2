import { generateVAPIDKeys } from 'web-push';
import type { PrismaService } from '../../prisma/prisma.service';

// The VAPID keys are read when push.service is first loaded: set them before requiring it.
const keys = generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = keys.publicKey;
process.env.VAPID_PRIVATE_KEY = keys.privateKey;
const { PushService } = require('./push.service') as typeof import('./push.service');

describe('PushService with the real web-push module', () => {
    it('enables push with VAPID keys and reaches the network for each subscription', async () => {
        const deleteMany = jest.fn();
        const prisma = {
            pushSubscription: {
                findMany: jest.fn().mockResolvedValue([
                    {
                        endpoint: 'https://127.0.0.1:9/push/unreachable',
                        p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
                        auth: 'tBHItJI5svbpez7KI4CCXg',
                    },
                ]),
                deleteMany,
            },
        } as unknown as PrismaService;
        const service = new PushService(prisma);
        const warn = jest
            .spyOn((service as unknown as { logger: { warn: () => void } }).logger, 'warn')
            .mockImplementation(() => undefined);

        service.onModuleInit();
        await service.sendToUsers(['user-1'], { title: 't', body: 'b' });

        expect(service.getPublicKey()).toEqual({ publicKey: keys.publicKey });
        // A network failure (not a TypeError from a broken import) and no status: nothing pruned.
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('ECONNREFUSED'));
        expect(deleteMany).not.toHaveBeenCalled();
    });
});
