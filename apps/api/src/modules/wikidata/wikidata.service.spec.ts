import { WikidataService } from './wikidata.service';

function mockWikidataResponse(body: unknown): void {
    jest.spyOn(global, 'fetch').mockResolvedValue(
        new Response(JSON.stringify(body), { status: 200 }),
    );
}

describe('WikidataService.resolveLabel', () => {
    const service = new WikidataService();

    afterEach(() => jest.restoreAllMocks());

    it('prefers the French label and capitalizes it', async () => {
        mockWikidataResponse({
            entities: {
                Q33999: {
                    id: 'Q33999',
                    labels: { fr: { value: 'acteur' }, en: { value: 'actor' } },
                },
            },
        });

        await expect(service.resolveLabel('Q33999')).resolves.toBe('Acteur');
    });

    it('falls back to the English label', async () => {
        mockWikidataResponse({
            entities: { Q33999: { id: 'Q33999', labels: { en: { value: 'actor' } } } },
        });

        await expect(service.resolveLabel('Q33999')).resolves.toBe('Actor');
    });

    it('returns undefined when the entity or the entities map is missing', async () => {
        mockWikidataResponse({ entities: {} });
        await expect(service.resolveLabel('Q33999')).resolves.toBeUndefined();

        mockWikidataResponse({});
        await expect(service.resolveLabel('Q33999')).resolves.toBeUndefined();
    });
});
