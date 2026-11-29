import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiException } from '../../../shared/errors/api-exception';
import { ErrorCode } from '../../../shared/errors/error-codes';
import { Public } from '../../../shared/rbac/public.decorator';
import { DEFAULT_RADIUS_KM, GeoFilter, SearchQueryService } from '../application/search-query.service';
import {
  SearchMedicinesQueryDto,
  SearchOffersQueryDto,
  SearchPharmaciesQueryDto,
  SearchDoctorsQueryDto,
  SearchProvidersQueryDto,
  SearchServicesQueryDto,
  SearchSuggestQueryDto,
  SearchTrendingQueryDto,
  SearchEverythingQueryDto,
} from './search.dto';

function geoOf(dto: { lat?: number; lng?: number; radiusKm?: number }): GeoFilter | undefined {
  const hasLat = dto.lat !== undefined;
  const hasLng = dto.lng !== undefined;
  if (hasLat !== hasLng) {
    throw new ApiException(ErrorCode.VALIDATION_ERROR, 'lat and lng must be given together.', { field: hasLat ? 'lng' : 'lat' });
  }
  return hasLat ? { lat: dto.lat!, lng: dto.lng!, radiusKm: dto.radiusKm ?? DEFAULT_RADIUS_KM } : undefined;
}

/**
 * Work 98: Module 14's public search API (module-14 §9, minimal). No sign-in: discovery is open,
 * like the catalogue. Results come from Search's own projections; buying re-verifies everything.
 */
@Public()
@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchQueryService) {}

  /** Medicines and health products by English or Amharic name, with nearby availability. */
  @Get('medicines')
  medicines(@Query() dto: SearchMedicinesQueryDto) {
    return this.search.medicines({
      q: dto.q,
      categoryId: dto.categoryId,
      rx: dto.rx,
      geo: geoOf(dto),
      availableOnly: dto.availableOnly,
      page: dto.page ?? 1,
      size: dto.size ?? 20,
    });
  }

  /** Where a product can be bought now: nearest first with a location, else cheapest. */
  @Get('medicines/:productId/pharmacies')
  async offers(@Param('productId', new ParseUUIDPipe()) productId: string, @Query() dto: SearchOffersQueryDto) {
    return { items: await this.search.offers(productId, geoOf(dto), dto.limit ?? 20) };
  }

  /** Transacting pharmacies by name, branch or city; nearest first with a location. */
  @Get('pharmacies')
  pharmacies(@Query() dto: SearchPharmaciesQueryDto) {
    return this.search.pharmacies({ q: dto.q, geo: geoOf(dto), page: dto.page ?? 1, size: dto.size ?? 20 });
  }

  /** Work 162: hospitals, clinics, diagnostic centres and labs; nearest first with a location. */
  @Get('providers')
  providers(@Query() dto: SearchProvidersQueryDto) {
    return this.search.providers({
      q: dto.q,
      type: dto.type,
      city: dto.city,
      specialty: dto.specialty,
      serviceType: dto.serviceType,
      emergency: dto.emergency,
      geo: geoOf(dto),
      page: dto.page ?? 1,
      size: dto.size ?? 20,
    });
  }

  /** Work 167: doctors by name, specialty, facility or language; soonest available first. */
  @Get('doctors')
  doctors(@Query() dto: SearchDoctorsQueryDto) {
    const geo = geoOf(dto);
    if (dto.sort === 'distance' && !geo) {
      throw new ApiException(ErrorCode.VALIDATION_ERROR, 'Sorting by distance needs a location.', { code: 'LOCATION_REQUIRED_FOR_DISTANCE_SORT' });
    }
    return this.search.doctors({
      q: dto.q,
      specialty: dto.specialty,
      providerId: dto.providerId,
      telemedicine: dto.telemedicine,
      availableOnly: dto.availableOnly,
      geo,
      sort: dto.sort,
      page: dto.page ?? 1,
      size: dto.size ?? 20,
    });
  }

  /** Work 162: lab tests, imaging and screening packages across providers, by price or distance. */
  @Get('services')
  services(@Query() dto: SearchServicesQueryDto) {
    const geo = geoOf(dto);
    if (dto.sort === 'distance' && !geo) {
      throw new ApiException(ErrorCode.VALIDATION_ERROR, 'Sorting by distance needs a location.', { code: 'LOCATION_REQUIRED_FOR_DISTANCE_SORT' });
    }
    return this.search.services({
      q: dto.q,
      serviceType: dto.serviceType,
      providerId: dto.providerId,
      city: dto.city,
      geo,
      sort: dto.sort,
      page: dto.page ?? 1,
      size: dto.size ?? 20,
    });
  }

  /** Work 182: one search across medicines, pharmacies, doctors, providers and tests. */
  @Get()
  everything(@Query() dto: SearchEverythingQueryDto) {
    return this.search.everything({ q: dto.q, geo: geoOf(dto), size: dto.size ?? 5 });
  }

  /** Work 158: popular searches, products and pharmacies to offer while the customer types. */
  @Get('suggest')
  async suggest(@Query() dto: SearchSuggestQueryDto) {
    return { items: await this.search.suggest(dto.q, dto.limit ?? 8) };
  }

  /** Work 158: the searches most made this week that found something. */
  @Get('trending')
  async trending(@Query() dto: SearchTrendingQueryDto) {
    return { items: await this.search.trending(dto.limit ?? 10) };
  }
}
