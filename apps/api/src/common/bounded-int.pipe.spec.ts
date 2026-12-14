import { BadRequestException } from '@nestjs/common';
import { BoundedIntPipe } from './bounded-int.pipe';

describe('BoundedIntPipe', () => {
    const pipe = new BoundedIntPipe(1, 100, 24);

    it('falls back when the param is absent', () => {
        expect(pipe.transform(undefined)).toBe(24);
        expect(pipe.transform('')).toBe(24);
    });

    it('accepts an integer within bounds', () => {
        expect(pipe.transform('1')).toBe(1);
        expect(pipe.transform('100')).toBe(100);
    });

    it.each(['0', '101', '2.5', 'abc', '-3'])('refuses %s', (value) => {
        expect(() => pipe.transform(value)).toThrow(BadRequestException);
    });
});
