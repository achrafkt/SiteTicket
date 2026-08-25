import { Module } from '@nestjs/common';
import { ProjectHubController } from './project-hub.controller';
import { ProjectHubAccessService } from './project-hub-access.service';
import { ProjectHubService } from './project-hub.service';
import { ProjectHubReportService } from './project-hub-report.service';
import { GeocodingService } from './geocoding.service';

@Module({
  controllers: [ProjectHubController],
  providers: [
    ProjectHubService,
    ProjectHubAccessService,
    ProjectHubReportService,
    GeocodingService,
  ],
  exports: [ProjectHubService, ProjectHubAccessService],
})
export class ProjectHubModule {}
