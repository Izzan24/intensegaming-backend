import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ProfilesService } from './profiles.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { AppRole, Roles } from '../auth/roles.decorator';

@Controller('profiles')
export class ProfilesController {
  constructor(private readonly profilesService: ProfilesService) {}

  @Get('leaderboard')
  getLeaderboard(@Query('limit') limit?: string) {
    return this.profilesService.getLeaderboard(Math.min(Number(limit) || 20, 50));
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  getMe(@Req() req: any) {
    return this.profilesService.getMe(req.user);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin')
  listAll(@Query('q') q?: string, @Query('role') role?: string) {
    return this.profilesService.listAllUsers(q, role);
  }

  @Post('staff')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin')
  createStaff(
    @Req() req: any,
    @Body()
    body: {
      username: string;
      email: string;
      password: string;
      role: AppRole;
      bio?: string;
    },
  ) {
    return this.profilesService.createStaffAccount(req.user, body);
  }

  @Patch(':id/role')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin')
  updateRole(
    @Req() req: any,
    @Param('id') id: string,
    @Body('role') role: string,
  ) {
    return this.profilesService.updateRole(req.user, id, role);
  }

  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin')
  updateStatus(
    @Req() req: any,
    @Param('id') id: string,
    @Body('status') status: 'active' | 'suspended',
  ) {
    return this.profilesService.updateStatus(req.user, id, status);
  }

  @Post('exp')
  @UseGuards(JwtAuthGuard)
  claimExp(
    @Req() req: any,
    @Body()
    body: {
      action: string;
      amount: number;
      referenceKey?: string;
      badge?: string;
      incrementField?: 'articles_read' | 'votes_cast' | 'comments_count';
    },
  ) {
    const safeAmount = Math.min(Math.max(Number(body.amount) || 0, 1), 50);
    if (!body.action) {
      throw new BadRequestException('Action wajib diisi.');
    }
    return this.profilesService.awardExp(
      req.user.id,
      body.action,
      safeAmount,
      body.referenceKey,
      body.badge,
      body.incrementField,
    );
  }
}
