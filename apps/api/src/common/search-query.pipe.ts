import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';
import { MAX_SEARCH_LENGTH } from './validation.constants';

/** Optional free-text search query param, bounded to `MAX_SEARCH_LENGTH`. */
@Injectable()
export class SearchQueryPipe implements PipeTransform<string | undefined, string | undefined> {
    transform(value: string | undefined): string | undefined {
        // A repeated query param arrives as an array.
        if (value !== undefined && typeof value !== 'string') {
            throw new BadRequestException('Recherche invalide.');
        }
        if (value !== undefined && value.length > MAX_SEARCH_LENGTH) {
            throw new BadRequestException('Recherche trop longue.');
        }
        return value;
    }
}
