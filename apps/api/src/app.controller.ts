import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';
import { Public } from './modules/auth/decorators/public.decorator';

@Controller()
export class AppController {
    constructor(private readonly appService: AppService) {}

    /** Health check: the only route reachable without a Clerk JWT. */
    @Public()
    @Get()
    getHello(): string {
        return this.appService.getHello();
    }
}
