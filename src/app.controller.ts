import { Controller, Get } from '@nestjs/common';

@Controller()
export class AppController {
  @Get()
  getStatus() {
    return { name: 'Intense Gaming API', status: 'ok' };
  }
}
