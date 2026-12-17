import {inject, Injectable} from '@angular/core';
import {DocumentResult, RelationalResult} from '../components/data-view/models/result-set.model';
import {DocumentSchema, DocumentSchemaSource} from '../views/mappings/mapping.model';
import {HttpClient} from '@angular/common/http';
import {WebuiSettingsService} from './webui-settings.service';
import {DataModel} from '../models/ui-request.model';
import {AdapterMappings, DocumentMappingCreate, DocumentMappingDetail, DocumentMappingSource, DocumentMappingSourceKey, DocumentMappingUpdate, MappingConversionRequest, MappingConversionValidation, MappingCreate, MappingDetail, MappingError, MappingSource, MappingSummary, MappingUpdate} from '../views/mappings/mapping.model';

@Injectable({providedIn: 'root'})
export class MappingService {
    private readonly http = inject(HttpClient);
    private readonly baseUrl = inject(WebuiSettingsService).getConnection('crud.rest');

    getSummaries(adapterIds: number[]) {
        return this.http.post<{adapters: AdapterMappings[]}>(`${this.baseUrl}/getAdapterMappings`, {adapterIds});
    }

    getMappings(adapterId?: number, targetEntityId?: number) {
        return this.http.post<{mappings: MappingSummary[]; dataModels?: DataModel[]; adapterSourceModels?: DataModel[]}>(`${this.baseUrl}/getMappings`, {
            ...(adapterId == null ? {} : {adapterId}), ...(targetEntityId == null ? {} : {targetEntityId})
        });
    }

    getMapping(mappingId: number) {
        return this.http.post<MappingDetail | DocumentMappingDetail>(`${this.baseUrl}/getMapping`, {mappingId});
    }

    getSources(adapterId?: number, targetEntityId?: number) {
        return this.http.post<{sources: MappingSource[]}>(`${this.baseUrl}/getRelMappingSources`, {
            ...(adapterId == null ? {} : {adapterId}), ...(targetEntityId == null ? {} : {targetEntityId})
        });
    }

    getDraft(adapterId: number, targetEntityId: number, existingTargetEntityId?: number, sourceAllocationId?: number) {
        return this.http.post<MappingDetail>(`${this.baseUrl}/getRelMappingDraft`, {adapterId, targetEntityId,
            ...(existingTargetEntityId == null ? {} : {existingTargetEntityId}), ...(sourceAllocationId == null ? {} : {sourceAllocationId})});
    }

    create(request: MappingCreate) {
        return this.http.post<MappingDetail>(`${this.baseUrl}/createRelMapping`, request);
    }

    getDocumentSources(adapterId?: number, targetEntityId?: number) {
        return this.http.post<{sources: DocumentMappingSource[]}>(`${this.baseUrl}/getDocumentMappingSources`, {
            ...(adapterId == null ? {} : {adapterId}), ...(targetEntityId == null ? {} : {targetEntityId})
        });
    }

    getDocumentDraft({adapterId, sourceEntityId, sourceAllocationId}: DocumentMappingSourceKey, existingTargetEntityId?: number) {
        return this.http.post<DocumentMappingDetail>(`${this.baseUrl}/getDocumentMappingDraft`, {
            adapterId, sourceEntityId, sourceAllocationId, ...(existingTargetEntityId == null ? {} : {existingTargetEntityId})
        });
    }

    createDocument(request: DocumentMappingCreate) {
        return this.http.post<DocumentMappingDetail>(`${this.baseUrl}/createDocumentMapping`, request);
    }

    updateDocument(request: DocumentMappingUpdate) {
        return this.http.post<DocumentMappingDetail>(`${this.baseUrl}/updateDocumentMapping`, request);
    }

    discoverDocumentSchema(source: DocumentSchemaSource, sampleSize: number) {
        const context = 'mappingId' in source
            ? {adapterId: source.adapterId, mappingId: source.mappingId, expectedRevision: source.expectedRevision}
            : {adapterId: source.adapterId, sourceEntityId: source.sourceEntityId, sourceAllocationId: source.sourceAllocationId};
        return this.http.post<DocumentSchema>(`${this.baseUrl}/discoverDocumentMappingSchema`, {...context, sampleSize});
    }

    remove(mappingId: number, expectedRevision: string) {
        return this.http.post<{removed: boolean}>(`${this.baseUrl}/removeMapping`, {mappingId, expectedRevision});
    }

    getDetail(adapterId: number, mappingId: number) {
        return this.http.post<MappingDetail | DocumentMappingDetail>(`${this.baseUrl}/getAdapterMapping`, {adapterId, mappingId});
    }

    update(request: MappingUpdate) {
        return this.http.post<MappingDetail>(`${this.baseUrl}/updateRelMapping`, request);
    }

    validateConversions(request: MappingConversionRequest) {
        return this.http.post<MappingConversionValidation>(`${this.baseUrl}/validateRelMappingConversions`, request);
    }

    previewRelational(request: MappingCreate | MappingUpdate) {
        const endpoint = 'mappingId' in request ? 'previewRelMapping' : 'previewCreateRelMapping';
        return this.http.post<RelationalResult>(`${this.baseUrl}/${endpoint}`, request);
    }

    previewDocument(request: DocumentMappingCreate | DocumentMappingUpdate) {
        const endpoint = 'mappingId' in request ? 'previewDocumentMapping' : 'previewCreateDocumentMapping';
        return this.http.post<DocumentResult>(`${this.baseUrl}/${endpoint}`, request);
    }

    static error(error: any): MappingError {
        const body = error?.error;
        return body && typeof body.message === 'string' ? body : {
            code: 'REQUEST_FAILED',
            message: error?.status === 0 ? 'Cannot reach the server. Check the connection and try again.' : 'The mapping request failed. Please try again.'
        };
    }
}
