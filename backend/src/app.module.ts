import { SearchModule } from './modules/search/search.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { MiddlewareConsumer, Module, NestModule, ValidationPipe } from '@nestjs/common';
import { SelectedOrganizationMiddleware } from './shared/http/selected-organization';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { SharedModule } from './shared/shared.module';
import { HealthModule } from './shared/health/health.module';
import { HttpSecurityModule } from './shared/http/http-security.module';
import { AllExceptionsFilter } from './shared/errors/all-exceptions.filter';
import { ResponseInterceptor } from './shared/errors/response.interceptor';
import { IdentityModule } from './modules/identity/identity.module';
import { ProfilesModule } from './modules/profiles/profiles.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { PharmacyInventoryModule } from './modules/pharmacy-inventory/pharmacy-inventory.module';
import { PrescriptionMatchingModule } from './modules/prescription-matching/prescription-matching.module';
import { OrdersModule } from './modules/orders/orders.module';
import { PaymentModule } from './modules/payment/payment.module';
import { DeliveryModule } from './modules/delivery/delivery.module';
import { AdminModule } from './modules/admin/admin.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { DiagnosticsModule } from './modules/diagnostics/diagnostics.module';
import { ConsultationsModule } from './modules/consultations/consultations.module';

/**
 * Root module. Phase 0 wires the cross-cutting SharedModule + HealthModule and registers the
 * global error filter, success-envelope interceptor, and validation pipe. Feature modules
 * (identity, profiles, notifications, …) are added here as they are implemented, per
 * architecture/00-implementation-roadmap.md.
 */
@Module({
  imports: [
    SharedModule,
    HealthModule,
    HttpSecurityModule,
    IdentityModule,
    ProfilesModule,
    CatalogModule,
    PharmacyInventoryModule,
    PrescriptionMatchingModule,
    OrdersModule,
    PaymentModule,
    DeliveryModule,
    AdminModule,
    ReviewsModule,
    // Work 98: Module 14 minimal search.
    SearchModule,
    NotificationsModule,
    // Work 172: Module 11, lab bookings.
    DiagnosticsModule,
    ConsultationsModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    },
  ],
})
export class AppModule implements NestModule {
  /** Work 155: the organisation a request works in (`X-Organization-Id`), for every route. */
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(SelectedOrganizationMiddleware).forRoutes('*');
  }
}
