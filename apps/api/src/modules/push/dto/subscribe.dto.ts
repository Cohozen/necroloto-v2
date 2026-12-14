import { Type } from 'class-transformer';
import { IsObject, IsOptional, Matches, MaxLength, ValidateNested } from 'class-validator';
import { PUSH_ENDPOINT_PATTERN } from '../push.constants';

const BASE64URL = /^[A-Za-z0-9_-]+=*$/;

/** The `keys` object of a browser PushSubscription (ECDH + auth secret). */
export class SubscriptionKeysDto {
    @Matches(BASE64URL)
    @MaxLength(200)
    p256dh: string;

    @Matches(BASE64URL)
    @MaxLength(50)
    auth: string;
}

/**
 * A browser PushSubscription as produced by `PushSubscription.toJSON()`. The
 * optional `expirationTime` is whitelisted (browsers send it) but unused. The
 * endpoint must belong to a browser push service: the server POSTs to it on
 * every notification, so any other URL would turn it into a request relay.
 */
export class SubscribeDto {
    @Matches(PUSH_ENDPOINT_PATTERN)
    @MaxLength(1000)
    endpoint: string;

    @IsOptional()
    expirationTime?: number | null;

    @IsObject()
    @ValidateNested()
    @Type(() => SubscriptionKeysDto)
    keys: SubscriptionKeysDto;
}

/** Payload to remove a subscription (the endpoint identifies it). */
export class UnsubscribeDto {
    @Matches(PUSH_ENDPOINT_PATTERN)
    @MaxLength(1000)
    endpoint: string;
}
