import {Component, effect, ElementRef, HostListener, inject, OnDestroy, OnInit, ViewChild} from '@angular/core';
import {AbstractControl, FormArray, FormControl, FormGroup, ValidationErrors} from '@angular/forms';
import {ActivatedRoute, convertToParamMap, Router} from '@angular/router';
import {combineLatest, of, Subject, Subscription, timer} from 'rxjs';
import {catchError, distinctUntilChanged, map, startWith, switchMap} from 'rxjs/operators';
import {MappingService} from '../../services/mapping.service';
import {CatalogService} from '../../services/catalog.service';
import {NamespaceModel} from '../../models/catalog.model';
import {DataModel} from '../../models/ui-request.model';
import {ToasterService} from '../../components/toast-exposer/toaster.service';
import {BreadcrumbService} from '../../components/breadcrumb/breadcrumb.service';
import {BreadcrumbItem} from '../../components/breadcrumb/breadcrumb-item';
import {MappingSidebarService} from './mapping-sidebar.service';
import {isDocumentMappingDetail, MappingColumn, MappingColumnCheck, MappingConversionRequest, MappingDetail, MappingDraft, MappingError, MappingSummary, MappingUpdate, mappingDetailLink, mappingKindLabel, PhysicalSourceSelection, readPhysicalSource, mappingUsesSource, MAPPING_KINDS, MappingKind} from './mapping.model';

import {RelationalConstantsEditor} from './relational-mapping-constants';
import {parseMappingScalar, MappingScalarType} from './mapping-scalar-value';
import {MappingPreviewDialogComponent} from './mapping-preview-dialog.component';

const COPY_RULE = 'REL_COPY_COLUMN';

const CONVERT_RULE = 'REL_CONVERT_COLUMN';
const UNSPECIFIED_SCALE = -2147483648; // AlgDataType.SCALE_NOT_SPECIFIED

interface ConversionCheck {
    status: 'checking' | 'passed' | 'defaulted' | 'failed' | 'invalid' | 'unavailable' | 'empty';
    result?: MappingColumnCheck;
    requestError?: MappingError;
}

@Component({
    selector: 'app-mapping-editor',
    templateUrl: './mapping-editor.component.html',
    styleUrls: ['./mapping-editor.component.scss']
})
export class MappingEditorComponent implements OnInit, OnDestroy {
    @ViewChild(MappingPreviewDialogComponent, {static: true}) private previewDialog: MappingPreviewDialogComponent;
    readonly constants = new RelationalConstantsEditor();

    get canAddConstant(): boolean {
        return this.canEdit && !this.fixedTarget && !this.saving
            && this.constants.supportedTypes.length > 0;
    }

    constantsChanged() {
        this.clearRuleErrors();
        this.columns.updateValueAndValidity({emitEvent: false});
    }
    private readonly mappings = inject(MappingService);
    private readonly catalog = inject(CatalogService);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly toast = inject(ToasterService);
    private readonly breadcrumbs = inject(BreadcrumbService);
    private readonly sidebar = inject(MappingSidebarService);
    private readonly subscriptions = new Subscription();
    private readonly reload = new Subject<void>();
    private summaryRequest: Subscription;
    private confirmation: Promise<boolean>;
    private resolveConfirmation: (discard: boolean) => void;
    private baseline: string;
    private fieldSubscriptions = new Subscription();
    private validationMappings: MappingSummary[] = [];
    private summariesLoading = false;
    private nameBeforeRename = '';
    private conversionSubscription: Subscription;

    conversionChecks: Record<number, ConversionCheck> = {};
    defaultChecks: Record<number, ConversionCheck> = {};

    returnTargetEntityId: number;
    private returnSource: PhysicalSourceSelection;
    private returnKind: MappingKind;
    private draftSourceEntityId: number;
    private draftSourceAllocationId: number;
    private existingTargetEntityId: number;
    adapterId: number;
    adapterName = '';
    summaries: MappingSummary[] = [];
    detail: MappingDetail;
    ruleOptions: MappingDetail['availableRules'] = [];
    form: FormGroup;
    loading = true;
    saving = false;
    conflict = false;
    loadError: string;
    saveError: MappingError;
    refreshError = false;
    summaryError = false;
    confirmVisible = false;
    adapterContext = false;
    isCreate = false;
    readOnly = false;
    nameEditing = false;

    @ViewChild('mappingNameEditor', {read: ElementRef}) private mappingNameEditor: ElementRef<HTMLElement>;

    @ViewChild('mappingNameInput') set mappingNameInput(input: ElementRef<HTMLInputElement>) {
        if (input) {
            queueMicrotask(() => {
                if (this.nameEditing && input.nativeElement.isConnected) {
                    input.nativeElement.focus();
                    input.nativeElement.select();
                }
            });
        }
    }

    constructor() {
        effect(() => {
            if (this.catalog.listener() && !this.loading && !this.saving) {
                this.refreshSummaries();
                this.form?.get('targetNamespaceId').updateValueAndValidity({emitEvent: false});
                this.form?.get('logicalTableName').updateValueAndValidity({emitEvent: false});
                if (this.form) {
                    this.validateColumns();
                }
            }
        });
    }

    ngOnInit() {
        this.sidebar.show([]);
        this.subscriptions.add(combineLatest([
            this.route.paramMap, this.route.queryParamMap || of(convertToParamMap({})), this.reload.pipe(startWith(undefined))
        ]).pipe(
            switchMap(([params, query]) => {
                this.resetConversionChecks();
                this.summaryRequest?.unsubscribe();
                this.loading = true;
                this.loadError = null;
                this.summaryError = false;
                this.refreshError = false;
                this.detail = null;
                this.form = null;
                this.summaries = [];
                this.validationMappings = [];
                this.adapterName = '';
                this.adapterContext = params.has('adapterId');
                this.isCreate = !!this.route.snapshot?.data?.create;
                this.readOnly = !!this.route.snapshot?.data?.readOnly;
                this.returnKind = MAPPING_KINDS.find(kind => kind === query.get('returnKind'));
                this.returnTargetEntityId = query.has('returnTargetEntityId') ? this.parseId(query.get('returnTargetEntityId')) : null;
                const sourceReturnKeys = ['returnSourceAdapterId', 'returnSourceNamespace', 'returnSourceTable'];
                this.returnSource = sourceReturnKeys.some(key => query.has(key))
                    ? readPhysicalSource(query.get('returnSourceAdapterId'), query.get('returnSourceNamespace'), query.get('returnSourceTable')) : null;
                if (sourceReturnKeys.some(key => query.has(key)) && !this.returnSource) {
                    this.loadError = 'The physical source is invalid.';
                    return of(null);
                }
                this.existingTargetEntityId = query.has('existingTargetEntityId') ? this.parseId(query.get('existingTargetEntityId')) : null;
                this.draftSourceAllocationId = query.has('sourceAllocationId') ? this.parseId(query.get('sourceAllocationId')) : null;
                if (['returnTargetEntityId', 'existingTargetEntityId', 'sourceAllocationId'].some(key => query.has(key) && this.parseId(query.get(key)) == null)) {
                    this.loadError = 'The source or target ID is invalid.';
                    return of(null);
                }
                this.adapterId = this.parseId(params.get('adapterId') || query.get('adapterId'));
                const mappingId = params.has('mappingId') ? this.parseId(params.get('mappingId')) : null;
                this.setBreadcrumbs();
                if ((this.adapterContext && this.adapterId == null) || (query.has('adapterId') && this.adapterId == null)
                    || (params.has('mappingId') && mappingId == null)) {
                    this.loadError = 'The adapter or mapping ID is invalid.';
                    return of(null);
                }
                this.refreshSummaries();
                if (this.isCreate) {
                    const targetEntityId = query.has('targetEntityId') ? this.parseId(query.get('targetEntityId')) : null;
                    if (query.has('targetEntityId') && (targetEntityId == null || this.adapterId == null)) {
                        this.loadError = 'The source ID is invalid.';
                        return of(null);
                    }
                    if (targetEntityId == null || this.adapterId == null) {
                        this.loadError = 'Choose a source entity on the Mappings page before creating a mapping.';
                        return of(null);
                    }
                    this.draftSourceEntityId = targetEntityId;
                    const draft = this.existingTargetEntityId == null && this.draftSourceAllocationId == null
                        ? this.mappings.getDraft(this.adapterId, targetEntityId)
                        : this.mappings.getDraft(this.adapterId, targetEntityId, this.existingTargetEntityId ?? undefined, this.draftSourceAllocationId ?? undefined);
                    return draft.pipe(
                        catchError(error => {
                            this.loadError = MappingService.error(error).message;
                            return of(null);
                        })
                    );
                }
                if (mappingId == null) {
                    this.loadError = 'Choose a mapping from the mapping list.';
                    return of(null);
                }
                if (!this.adapterContext) {
                    return this.mappings.getMapping(mappingId).pipe(catchError(error => {
                        this.loadError = MappingService.error(error).message;
                        return of(null);
                    }));
                }
                return this.loadAdapterMappings(this.adapterId).pipe(
                    switchMap(adapter => {
                        if (!adapter) {
                            this.loadError = 'This source adapter is no longer available.';
                            return of(null);
                        }
                        this.adapterName = adapter.adapterName;
                        this.setSummaries(adapter.mappings);
                        this.setBreadcrumbs();
                        return this.mappings.getDetail(this.adapterId, mappingId);
                    }),
                    catchError(error => {
                        this.loadError = MappingService.error(error).message;
                        return of(null);
                    })
                );
            })
        ).subscribe(detail => {
            this.loading = false;
            if (!detail) {
                return;
            }
            if (isDocumentMappingDetail(detail)) {
                this.router.navigate(mappingDetailLink(detail, this.adapterContext ? this.adapterId : undefined), {
                    queryParams: this.returnQuery, replaceUrl: true
                });
                return;
            }
            this.acceptDetail(detail);
        }));
    }

    private parseId(value: string): number {
        if (!value || !/^\d+$/.test(value)) {
            return null;
        }
        const id = Number(value);
        return Number.isSafeInteger(id) && id >= 0 ? id : null;
    }

    private setBreadcrumbs() {
        this.breadcrumbs.setBreadcrumbs([
            this.adapterContext ? new BreadcrumbItem('Adapters', '/views/adapters') : new BreadcrumbItem('Mappings', '/views/mappings'),
            ...(this.adapterContext && this.adapterName ? [new BreadcrumbItem(`${this.adapterName} Mappings`, this.adapterMappingsLink)] : []),
            ...(!this.adapterContext && this.detail ? [new BreadcrumbItem(mappingKindLabel(this.detail.kind),
                ['/views/mappings/kind', this.detail.kind])] : []),
            new BreadcrumbItem(this.pageTitle)
        ]);
    }

    get pageTitle(): string {
        return this.isCreate ? 'Create Mapping' : this.readOnly ? 'Mapping Details' : 'Edit Mapping';
    }

    get adapterMappingsLink(): (string | number)[] | null {
        return this.adapterContext && this.adapterId != null ? ['/views/adapters', this.adapterId, 'mappings', 'list'] : null;
    }

    get canEdit(): boolean {
        return !!this.detail?.editable && !this.readOnly;
    }

    get fixedTarget(): boolean { return this.detail?.fixedTargetEntityId != null; }

    get schemaLocked(): boolean { return this.fixedTarget && !this.isCreate; }

    get returnQuery() {
        return this.returnTargetEntityId != null ? {returnTargetEntityId: this.returnTargetEntityId} : this.returnSource ? {
            returnSourceAdapterId: this.returnSource.adapterId,
            returnSourceNamespace: this.returnSource.namespaceName,
            returnSourceTable: this.returnSource.physicalName
        } : this.returnKind ? {returnKind: this.returnKind} : null;
    }

    get targetNamespaces(): NamespaceModel[] {
        return Array.from(this.catalog.namespaces().values())
            .filter(namespace => namespace.dataModel === DataModel.RELATIONAL)
            .sort((a, b) => a.name.localeCompare(b.name));
    }

    get targetNamespace(): NamespaceModel {
        return this.catalog.namespaces().get(this.form?.get('targetNamespaceId')?.value);
    }

    get targetModel(): DataModel {
        return this.targetNamespace?.dataModel || this.detail?.targetModel;
    }

    private setSummaries(summaries: MappingSummary[]) {
        this.summaries = summaries.filter(mapping => !this.returnSource || mappingUsesSource(mapping, this.returnSource)).sort((a, b) => a.mappingName.localeCompare(b.mappingName) || a.mappingId - b.mappingId);
        this.sidebar.show(this.summaries, this.isCreate ? undefined : this.detail?.mappingId,
            this.adapterContext ? this.adapterId : undefined, undefined, this.returnQuery);
    }

    private loadAdapterMappings(adapterId: number) {
        return this.mappings.getSummaries([adapterId]).pipe(
            map(response => response.adapters.find(adapter => adapter.adapterId === adapterId))
        );
    }

    refreshSummaries() {
        this.summaryRequest?.unsubscribe();
        this.summariesLoading = true;
        this.summaryRequest = this.mappings.getMappings().subscribe({
            next: response => {
                this.validationMappings = response.mappings;
                this.setSummaries(this.adapterContext ? response.mappings.filter(mapping => mapping.adapterId === this.adapterId) : response.mappings);
                this.form?.get('mappingName').updateValueAndValidity({emitEvent: false});
                this.summariesLoading = false;
                this.summaryError = false;
            },
            error: () => {
                this.summariesLoading = false;
                this.summaryError = true;
            }
        });
    }

    get columns(): FormArray {
        return this.form?.get('columns') as FormArray;
    }

    get dirty(): boolean {
        return !!this.form && JSON.stringify(this.draft()) !== this.baseline;
    }

    get canSave(): boolean {
        return this.canPreview && (this.dirty || this.isCreate);
    }

    get canPreview(): boolean {
        return this.canEdit && this.form.valid && !this.constants.form.invalid && !this.saving && !this.conflict
            && !this.summariesLoading && !this.summaryError && !Object.keys(this.saveError?.fieldErrors || {}).length
            && ![...Object.values(this.conversionChecks), ...Object.values(this.defaultChecks)].some(check => check.status === 'invalid') && this.defaultsValidated;
    }

    private get defaultsValidated(): boolean {
        return this.columns.controls.every(row => !row.get('defaultEnabled').enabled || !row.get('defaultEnabled').value
            || row.get('defaultType').value !== 'VALUE'
            || ['passed', 'defaulted', 'empty'].includes(this.defaultChecks[row.get('logicalColumnId').value]?.status ?? ''));
    }

    get mappingTitle(): string {
        return (this.form?.get('mappingName').value || '').trim() || this.detail?.mappingName;
    }

    get canRename(): boolean {
        return this.canEdit && this.form.get('mappingName').valid && !this.saving && !this.conflict
            && !this.summariesLoading && !this.summaryError && !this.saveError?.fieldErrors?.mappingName;
    }

    startRename() {
        if (!this.canEdit || this.saving) {
            return;
        }
        this.nameBeforeRename = this.form.get('mappingName').value;
        this.nameEditing = true;
    }

    cancelRename() {
        if (!this.nameEditing || this.saving) {
            return;
        }
        this.form.get('mappingName').setValue(this.nameBeforeRename);
        this.nameEditing = false;
    }

    onRenameFocusOut(event: FocusEvent) {
        if (!(event.relatedTarget instanceof Node) || !this.mappingNameEditor?.nativeElement.contains(event.relatedTarget)) {
            this.finishRename();
        }
    }

    @HostListener('document:click', ['$event.target'])
    onRenameOutsideClick(target: EventTarget) {
        if (this.nameEditing && this.mappingNameEditor && target instanceof Node
            && !this.mappingNameEditor.nativeElement.contains(target)
            && !(target instanceof Element && target.closest('.rename-mapping'))) {
            this.finishRename();
        }
    }

    renameMapping() {
        if (!this.canRename) {
            return;
        }
        this.finishRename();
    }

    private finishRename() {
        if (!this.nameEditing || this.saving) {
            return;
        }
        const name = this.form.get('mappingName');
        if (name.valid && !this.saveError?.fieldErrors?.mappingName) {
            name.setValue(name.value.trim());
            this.nameEditing = false;
        } else {
            this.cancelRename();
        }
    }

    get showSaveError(): boolean {
        return !!this.saveError && !Object.keys(this.saveError.fieldErrors || {}).length;
    }

    get includedCount(): number {
        return this.columns?.getRawValue().filter(column => column.included).length || 0;
    }

    setAllIncluded(included: boolean) {
        if (this.canEdit && !this.schemaLocked && !this.saving) {
            this.columns.controls.forEach(column => column.get('included').setValue(included));
        }
    }

    private isIncluded(detail: MappingDetail, columnId: number): boolean {
        return detail.columns.find(column => column.logicalColumnId === columnId).included;
    }

    sourceTypeDisplay(typeDisplay: string): string {
        return typeDisplay?.replace(/\s+NOT NULL$/i, '') || '';
    }

    private initialRuleType(column: MappingColumn): string {
        const saved = this.savedRuleType(this.detail, column.logicalColumnId);
        if (saved) {
            return saved;
        }
        // Older mappings can have an excluded column with a configured type but no remembered rule.
        const source = column.physicalReferences[0];
        if (!source?.type || !column.type || column.physicalReferences.length !== 1) {
            return COPY_RULE;
        }
        return source.type === column.type && (source.precision ?? null) === (column.precision ?? null)
            && (source.scale ?? null) === (column.scale ?? null)
            && this.sourceTypeDisplay(source.typeDisplay) === this.sourceTypeDisplay(column.typeDisplay) ? COPY_RULE : CONVERT_RULE;
    }

    private savedRuleType(detail: MappingDetail, columnId: number): string | undefined {
        return detail.rules?.find(rule => rule.targetLogicalColumnId === columnId)?.type ?? detail.excludedColumnRules?.[columnId];
    }

    ruleLabel(i: number): string {
        const row = this.columns.at(i).getRawValue();
        if (!this.detail.rules) {
            return 'Rule unavailable';
        }
        return this.detail.availableRules?.find(option => option.type === row.ruleType)?.label || `Unsupported rule (${row.ruleType})`;
    }

    canConfigureTarget(column: MappingColumn): boolean {
        return this.canEdit && !this.fixedTarget && !!column.targetTypeOptions?.length;
    }

    canSelectRule(column: MappingColumn): boolean {
        return this.canConfigureTarget(column) && this.ruleOptions.some(rule => rule.type === COPY_RULE)
            && this.ruleOptions.some(rule => rule.type === CONVERT_RULE);
    }

    private updateTargetTypeControls(row: AbstractControl, column: MappingColumn) {
        const enabled = row.get('included').value && this.canSelectRule(column) && row.get('ruleType').value === CONVERT_RULE;
        for (const name of ['targetType', 'targetPrecision', 'targetScale']) {
            if (enabled) {
                row.get(name).enable({emitEvent: false});
            } else {
                row.get(name).disable({emitEvent: false});
            }
        }
    }

    typeParameters(i: number) {
        return this.detail.typeParameters?.[this.columns.at(i).get('targetType').value];
    }

    targetTypeOptionLabel(column: MappingColumn, i: number, type: string): string {
        const row = this.columns.at(i);
        const targetType = row.get('targetType');
        if (targetType.enabled || targetType.value !== type) {
            return type;
        }
        const source = column.physicalReferences[0];
        if (row.get('ruleType').value === COPY_RULE && type === source?.type) {
            return this.sourceTypeDisplay(source.typeDisplay);
        }
        const precision = row.get('targetPrecision').value;
        const scale = row.get('targetScale').value;
        if (type === column.type && precision === (column.precision ?? null) && scale === (column.scale ?? null) && column.typeDisplay) {
            return this.sourceTypeDisplay(column.typeDisplay);
        }
        const displayPrecision = precision ?? (scale == null ? null : this.typeParameters(i)?.defaultPrecision);
        if (displayPrecision == null) {
            return type;
        }
        return scale == null ? `${type}(${displayPrecision})` : `${type}(${displayPrecision}, ${scale})`;
    }

    private defaultInput(value: unknown): string | null {
        return value == null ? null : typeof value === 'string' ? value : JSON.stringify(value);
    }

    defaultRelevant(i: number): boolean {
        const row = this.columns.at(i).getRawValue();
        return row.included && (row.ruleType === CONVERT_RULE || !row.targetNullable
            && this.detail.columns[i].physicalReferences.some(source => source.nullable));
    }

    defaultTooltip(i: number): string {
        return this.columns.at(i).get('ruleType').value === CONVERT_RULE ? 'Set if failed' : 'Set if null';
    }

    defaultValueType(row: AbstractControl): MappingScalarType {
        return this.scalarType(row.get('targetType').value);
    }

    private scalarType(type: string): MappingScalarType {
        return type === 'BOOLEAN' ? 'BOOLEAN'
            : ['TINYINT', 'SMALLINT', 'INTEGER', 'BIGINT', 'DECIMAL', 'FLOAT', 'REAL', 'DOUBLE'].includes(type) ? 'NUMBER' : 'STRING';
    }

    private defaultValue(row: {targetType: string; defaultType: 'VALUE' | 'ERROR' | 'NULL'; defaultValue: string | null}) {
        if (row.defaultType === 'NULL') { return null; }
        if (row.defaultType === 'ERROR') { return undefined; }
        const type = this.scalarType(row.targetType);
        return type === 'STRING' ? row.defaultValue ?? undefined : parseMappingScalar(row.defaultValue, type);
    }

    private updateDefaultControls(i: number) {
        const row = this.columns.at(i);
        const enabled = this.defaultRelevant(i) && this.canConfigureTarget(this.detail.columns[i]);
        if (!this.defaultRelevant(i) || !row.get('defaultEnabled').value) {
            row.patchValue({defaultEnabled: false, defaultType: 'VALUE', defaultValue: null}, {emitEvent: false});
        } else if (row.get('defaultType').value === 'NULL'
            && (row.get('ruleType').value !== CONVERT_RULE || !row.get('targetNullable').value)) {
            row.patchValue({defaultType: 'VALUE', defaultValue: null}, {emitEvent: false});
        }
        for (const name of ['defaultEnabled', 'defaultType', 'defaultValue']) {
            const active = enabled && (name === 'defaultEnabled' || row.get('defaultEnabled').value)
                && (name !== 'defaultValue' || row.get('defaultType').value === 'VALUE');
            if (active) { row.get(name).enable({emitEvent: false}); }
            else { row.get(name).disable({emitEvent: false}); }
        }
        row.updateValueAndValidity({emitEvent: false});
    }

    get ruleColumnWidth(): number {
        return Math.max(4, ...this.ruleOptions.map(rule => rule.label.length)) + 6;
    }

    get typeColumnWidth(): number {
        return Math.max(9, ...this.detail.columns.flatMap((column, i) => (column.targetTypeOptions ?? [column.type ?? ''])
            .map(type => this.targetTypeOptionLabel(column, i, type).length))) + 6;
    }

    private validateDefault(row: AbstractControl): ValidationErrors | null {
        const {targetType, targetPrecision, defaultEnabled, defaultType} = row.getRawValue();
        const parameters = this.detail.typeParameters?.[targetType];
        if (row.get('defaultEnabled')?.enabled && defaultEnabled && defaultType !== 'ERROR') {
            if (defaultType === 'NULL' && !row.get('targetNullable').value) { return {defaultValue: 'The default cannot be NULL for a non-nullable target.'}; }
            if (this.defaultValue(row.getRawValue()) === undefined) {
                return {defaultValue: `Enter a valid default value for ${targetType || 'the target type'}.`};
            }
            const value = row.get('defaultValue').value;
            const length = targetPrecision ?? parameters?.defaultPrecision;
            if (defaultType === 'VALUE' && ['VARCHAR', 'CHAR'].includes(targetType) && length != null && length >= 0 && value?.length > length) {
                return {defaultValue: `The default exceeds the ${targetType} length of ${length}.`};
            }
        }
        return null;
    }

    private validateTypeParameters(row: AbstractControl): ValidationErrors | null {
        const {targetType, targetPrecision, targetScale} = row.getRawValue();
        const parameters = this.detail.typeParameters?.[targetType];
        if (row.get('ruleType').enabled && !this.ruleOptions.some(rule => rule.type === row.get('ruleType').value)) {
            return {ruleType: 'Choose a supported mapping rule.'};
        }
        if (row.get('targetType').enabled && row.get('ruleType').value === CONVERT_RULE) {
            if (!targetType) { return {targetType: 'Choose a target type for Convert.'}; }
            const column = this.detail.columns.find(field => field.logicalColumnId === row.get('logicalColumnId').value);
            const supportedTypes = this.ruleOptions.find(rule => rule.type === CONVERT_RULE)?.supportedTargetTypes ?? [];
            if (!column?.targetTypeOptions?.includes(targetType) || !supportedTypes.includes(targetType)) {
                return {targetType: 'Choose a supported target type for Convert.'};
            }
        }
        if (!parameters || row.get('targetPrecision').disabled) {
            return null;
        }
        const precision = targetPrecision ?? parameters.defaultPrecision;
        const invalidPrecision = targetPrecision != null && (!Number.isInteger(targetPrecision)
            || targetPrecision < parameters.minPrecision || (parameters.maxPrecision != null && targetPrecision > parameters.maxPrecision));
        const invalidScale = targetScale != null && (!Number.isInteger(targetScale) || targetScale < 0
            || parameters.maxScale == null || targetScale > parameters.maxScale || precision == null || targetScale > precision);
        return invalidPrecision || invalidScale ? {typeParameters: true,
            ...(invalidPrecision ? {targetPrecision: 'Enter a valid precision or length.'} : {}),
            ...(invalidScale ? {targetScale: 'Enter a decimal scale between zero and the precision.'} : {})} : null;
    }

    private mappingNameValidator(detail: MappingDetail) {
        return (control: AbstractControl): ValidationErrors | null => {
            const value = (control.value || '').trim();
            if (!value || value.length > detail.validation.mappingNameMaxLength) {
                return {mappingName: true};
            }
            return this.validationMappings.some(mapping => mapping.mappingId !== detail.mappingId
                && mapping.mappingName.trim().toLowerCase() === value.toLowerCase()) ? {duplicateMappingName: true} : null;
        };
    }

    private identifierValidator(original: string, detail: MappingDetail) {
        const validation = detail.validation;
        const pattern = new RegExp(`^(?:${validation.identifierPattern})$`);
        return (control: AbstractControl): ValidationErrors | null => {
            const value = (control.value || '').trim();
            return value === original || (value && pattern.test(value) && value.length <= validation.identifierMaxLength)
                ? null : {identifier: true};
        };
    }

    private tableNameValidator(detail: MappingDetail) {
        return (control: AbstractControl): ValidationErrors | null => {
            const name = this.normalizeName(control.value || '', detail);
            const namespaceId = this.form?.get('targetNamespaceId')?.value ?? detail.namespaceId;
            return Array.from(this.catalog.entities().values()).some(entity => entity.namespaceId === namespaceId
                && ((this.isCreate && detail.fixedTargetEntityId == null) || entity.id !== detail.targetEntityId) && this.normalizeName(entity.name, detail) === name)
                ? {duplicateEntityName: true} : null;
        };
    }

    private columnNameValidator(detail: MappingDetail, columnId: number) {
        return (control: AbstractControl): ValidationErrors | null => {
            const name = this.normalizeName(control.value || '', detail);
            const rows = this.columns?.getRawValue() as MappingDraft['columns'];
            if (!rows || !control.parent || !this.columns.controls.includes(control.parent)) {
                return null;
            }
            if (control.parent.get('included').value && rows.some((row, i) => row.logicalColumnId !== columnId
                && (!this.fixedTarget || row.included) && this.normalizeName(row.included ? row.logicalName || '' : detail.columns[i].logicalName, detail) === name)) {
                return {duplicateColumnName: true};
            }
            return !this.isCreate && !this.fixedTarget && detail.columns.some(column => column.logicalColumnId !== columnId
                && this.normalizeName(column.logicalName, detail) === name) ? {existingColumnName: true} : null;
        };
    }

    private validateColumns() {
        this.columns.controls.forEach(column => {
            column.get('logicalName').updateValueAndValidity({onlySelf: true, emitEvent: false});
            column.updateValueAndValidity({onlySelf: true, emitEvent: false});
        });
        this.columns.updateValueAndValidity({emitEvent: false});
        this.constants.form.updateValueAndValidity({emitEvent: false});

    }

    private targetCompatibilityErrors(control: FormArray): ValidationErrors | null {
        if (!this.fixedTarget || !this.isCreate) { return null; }
        const included = control.getRawValue().filter(column => column.included);
        const targets = this.detail.targetColumns || [];
        const matches = included.length === targets.length && targets.every(target => included.some(row => {
            const source = this.detail.columns.find(column => column.logicalColumnId === row.logicalColumnId);
            return this.normalizeName(row.logicalName, this.detail) === this.normalizeName(target.logicalName, this.detail)
                && source.typeDisplay === target.typeDisplay && source.nullable === target.nullable;
        }));
        return matches ? null : {incompatibleTarget: true};
    }

    targetColumn(i: number) {
        const name = this.columns.at(i).get('logicalName').value;
        return this.fixedTarget ? this.detail.targetColumns?.find(column => this.normalizeName(column.logicalName, this.detail) === this.normalizeName(name, this.detail)) : this.detail.columns[i];
    }

    private clearFieldError(field: string) {
        if (this.saveError?.code === 'REVISION') { return; }
        if (this.saveError?.fieldErrors?.[field]) {
            const fieldErrors = {...this.saveError.fieldErrors};
            delete fieldErrors[field];
            this.saveError = Object.keys(fieldErrors).length ? {...this.saveError, fieldErrors} : null;
        }
    }

    private clearRuleErrors() {
        if (!this.saveError?.fieldErrors || this.saveError.code === 'REVISION') { return; }
        const fieldErrors = Object.fromEntries(Object.entries(this.saveError.fieldErrors)
            .filter(([key]) => key !== 'columns' && !key.startsWith('columns.') && key !== 'constants' && !key.startsWith('constants.')));
        if (Object.keys(fieldErrors).length !== Object.keys(this.saveError.fieldErrors).length) {
            this.saveError = Object.keys(fieldErrors).length ? {...this.saveError, fieldErrors} : null;
        }
    }

    columnError(index: number, field: string): string | null {
        const row = this.columns.at(index);
        const key = `columns.${row.get('logicalColumnId').value}${field ? '.' + field : ''}`;
        const serverError = this.saveError?.fieldErrors?.[key]
            ?? this.defaultChecks[row.get('logicalColumnId').value]?.requestError?.fieldErrors?.[key]
            ?? this.conversionChecks[row.get('logicalColumnId').value]?.requestError?.fieldErrors?.[key];
        if (serverError) { return serverError; }
        return field === 'logicalName' ? this.fieldError(row.get(field), key) : row.errors?.[field] ?? null;
    }

    columnTooltipError(index: number, field: string): string | null {
        const value = this.columns.at(index).get(field)?.value;
        if ((field === 'logicalName' && !value?.trim()) || (field === 'targetType' && !value)) { return null; }
        return this.columnError(index, field);
    }

    rulesError(): string | null {
        return this.saveError?.fieldErrors?.columns ?? this.constants.error(-1, '', this.saveError)
            ?? (this.columns.hasError('noIncludedFields') ? 'Include at least one field in the target entity.'
                : this.columns.hasError('incompatibleTarget') ? 'The included source fields must match all existing target columns in name, type and nullability.' : null);
    }

    fieldError(control: AbstractControl, field: string): string | null {
        const serverError = this.saveError?.fieldErrors?.[field];
        if (serverError || !control.invalid) {
            return serverError || null;
        }
        if (control.hasError('duplicateMappingName')) {
            return 'A mapping with this name already exists.';
        }
        if (control.hasError('duplicateEntityName')) {
            return 'An entity with this name already exists in the namespace.';
        }
        if (field === 'targetNamespaceId') {
            return 'Choose an available relational namespace.';
        }
        if (control.hasError('duplicateColumnName')) {
            return 'Logical column names must be unique.';
        }
        if (control.hasError('existingColumnName')) {
            return 'This name belongs to another column. Simultaneous name swaps are not supported.';
        }
        return field === 'mappingName'
            ? this.detail.validation.mappingNameMessage
            : this.detail.validation.identifierMessage;
    }

    private acceptDetail(detail: MappingDetail) {
        this.resetConversionChecks();
        this.fieldSubscriptions.unsubscribe();
        this.fieldSubscriptions = new Subscription();
        this.detail = detail;
        this.ruleOptions = detail.availableRules?.filter(option => option.type === COPY_RULE || option.type === CONVERT_RULE) ?? [];
        this.adapterId = detail.adapterId;
        this.adapterName = detail.adapterName;
        this.conflict = false;
        this.saveError = null;
        this.nameEditing = false;
        this.form = null;
        this.form = new FormGroup({
            mappingName: new FormControl(detail.mappingName, this.mappingNameValidator(detail)),
            targetNamespaceId: new FormControl(detail.namespaceId, control =>
                this.catalog.namespaces().get(control.value)?.dataModel === DataModel.RELATIONAL ? null : {namespace: true}),
            logicalTableName: new FormControl(detail.logicalTableName, [this.identifierValidator(detail.logicalTableName, detail), this.tableNameValidator(detail)]),
            columns: new FormArray(detail.columns.map(column => {
                const included = this.isIncluded(detail, column.logicalColumnId);
                const configure = included && this.canConfigureTarget(column);
                const ruleType = this.initialRuleType(column);
                const selectRule = included && this.canSelectRule(column);
                const convert = selectRule && ruleType === CONVERT_RULE;
                const savedRule = detail.rules.find(rule => rule.targetLogicalColumnId === column.logicalColumnId);
                return new FormGroup({
                    logicalColumnId: new FormControl(column.logicalColumnId),
                    included: new FormControl(included),
                    logicalName: new FormControl({value: column.logicalName, disabled: !included},
                        [this.identifierValidator(column.logicalName, detail), this.columnNameValidator(detail, column.logicalColumnId)]),
                    ruleType: new FormControl({value: ruleType, disabled: !selectRule}),
                    targetType: new FormControl({value: column.type, disabled: !convert}),
                    targetNullable: new FormControl({value: column.nullable, disabled: !configure}),
                    targetPrecision: new FormControl({value: column.precision ?? null, disabled: !convert}),
                    targetScale: new FormControl({value: column.scale ?? null, disabled: !convert}),
                    defaultEnabled: new FormControl(!!savedRule?.errorAsDefault || savedRule?.defaultValue !== undefined),
                    defaultType: new FormControl<'VALUE' | 'ERROR' | 'NULL'>(savedRule?.errorAsDefault ? 'ERROR' : savedRule?.defaultValue === null ? 'NULL' : 'VALUE'),
                    defaultValue: new FormControl(this.defaultInput(savedRule?.defaultValue))
                }, [row => this.validateTypeParameters(row), row => this.validateDefault(row)]);
            }), control => {
                const rows = (control as FormArray).getRawValue() as MappingDraft['columns'];
                const errors = {...(rows.some(c => c.included) || this.constants.fields.length ? {} : {noIncludedFields: true}), ...this.targetCompatibilityErrors(control as FormArray)};
                return Object.keys(errors).length ? errors : null;
            })
        });
        this.constants.sourceNames = () => this.columns.getRawValue().map(column => column.logicalName);
        this.constants.includedSourceCount = () => this.includedCount;
        this.constants.normalize = name => this.normalizeName(name, this.detail);
        this.constants.reset(detail);
        this.fieldSubscriptions.add(this.constants.form.valueChanges.subscribe(() => this.constantsChanged()));
        for (const field of ['mappingName', 'logicalTableName']) {
            this.fieldSubscriptions.add(this.form.get(field).valueChanges.subscribe(() => this.clearFieldError(field)));
        }
        this.fieldSubscriptions.add(this.form.get('targetNamespaceId').valueChanges.subscribe(() => {
            this.clearFieldError('targetNamespaceId');
            this.clearFieldError('logicalTableName');
            this.form.get('logicalTableName').updateValueAndValidity({emitEvent: false});
            this.validateColumns();
        }));
        this.columns.controls.forEach((column, i) => {
            const original = detail.columns[i];
            this.fieldSubscriptions.add(column.get('logicalName').valueChanges.subscribe(() => {
                this.clearRuleErrors();
                this.validateColumns();
            }));
            this.fieldSubscriptions.add(column.get('ruleType').valueChanges.subscribe(ruleType => {
                if (ruleType === COPY_RULE) {
                    const source = original.physicalReferences[0]?.type ? original.physicalReferences[0] : original;
                    column.patchValue({targetType: source.type, targetPrecision: source.precision ?? null,
                        targetScale: source.scale ?? null}, {emitEvent: false});
                } else {
                    column.patchValue({targetType: null, targetPrecision: null, targetScale: null}, {emitEvent: false});
                }
                ['targetType', 'targetPrecision', 'targetScale'].forEach(name => column.get(name).markAsUntouched());
                this.updateTargetTypeControls(column, original);
                this.updateDefaultControls(i);
                this.clearRuleErrors();
            }));
            this.fieldSubscriptions.add(column.get('targetType').valueChanges.subscribe(() => {
                column.patchValue({targetPrecision: null, targetScale: null}, {emitEvent: false});
            }));
            this.fieldSubscriptions.add(column.get('defaultType').valueChanges.subscribe(() => column.get('defaultValue').reset(null, {emitEvent: false})));
            for (const control of ['targetType', 'targetNullable', 'targetPrecision', 'targetScale', 'defaultEnabled', 'defaultType', 'defaultValue']) {
                this.fieldSubscriptions.add(column.get(control).valueChanges.subscribe(() => { this.updateDefaultControls(i); this.clearRuleErrors(); }));
            }
            this.fieldSubscriptions.add(column.get('included').valueChanges.subscribe(included => {
                if (included && this.canEdit && !this.schemaLocked) {
                    column.get('logicalName').enable({emitEvent: false});
                } else {
                    column.get('logicalName').disable({emitEvent: false});
                }
                if (included && this.canSelectRule(original)) {
                    column.get('ruleType').enable({emitEvent: false});
                } else {
                    column.get('ruleType').disable({emitEvent: false});
                }
                if (included && this.canConfigureTarget(original)) {
                    column.get('targetNullable').enable({emitEvent: false});
                } else {
                    column.get('targetNullable').disable({emitEvent: false});
                }
                this.updateTargetTypeControls(column, original);
                this.updateDefaultControls(i);
                this.clearRuleErrors();
                this.validateColumns();
            }));
        });
        this.validateColumns();
        this.columns.controls.forEach((_, i) => this.updateDefaultControls(i));
        if (this.fixedTarget) {
            this.form.get('targetNamespaceId').disable({emitEvent: false});
            this.form.get('logicalTableName').disable({emitEvent: false});
        }
        if (this.schemaLocked) { this.columns.disable({emitEvent: false}); }
        if (this.fixedTarget || !this.canEdit) { this.constants.form.disable({emitEvent: false}); }
        else { this.constants.form.enable({emitEvent: false}); }
        if (!this.canEdit) { this.form.disable(); }
        this.baseline = JSON.stringify(this.draft());
        this.setBreadcrumbs();
        this.setSummaries(this.summaries.map(m => m.mappingId === detail.mappingId ? detail : m));
        this.watchConversionChecks();
    }

    private resetConversionChecks() {
        this.conversionSubscription?.unsubscribe();
        this.conversionChecks = {};
        this.defaultChecks = {};
    }

    private conversionRequest(i: number): MappingConversionRequest | null {
        if (!this.canEdit) {
            return null;
        }
        const column = this.draft().columns[i];
        const original = this.detail.columns[i];
        const row = this.columns.at(i);
        if (!column.included || !original.targetTypeOptions?.length || original.physicalReferences.length !== 1
            || !row.get('targetType').value || Object.keys(row.errors ?? {}).some(key => key !== 'defaultValue') || !(row.get('ruleType').value === CONVERT_RULE
                || !row.get('targetNullable').value && original.physicalReferences.some(source => source.nullable))) {
            return null;
        }
        const {defaultValue, errorAsDefault, ...conversion} = column;
        return {
            adapterId: this.adapterId, expectedRevision: this.detail.revision,
            columns: [{...conversion, logicalName: original.logicalName}],
            ...(this.isCreate ? {
                targetEntityId: this.draftSourceEntityId ?? this.detail.targetEntityId,
                ...(this.existingTargetEntityId == null ? {} : {existingTargetEntityId: this.existingTargetEntityId}),
                ...(this.draftSourceAllocationId == null ? {} : {sourceAllocationId: this.draftSourceAllocationId})
            } : {mappingId: this.detail.mappingId})
        };
    }

    private defaultValidationRequest(i: number): MappingConversionRequest | null {
        const row = this.columns.at(i);
        if (!row.get('defaultEnabled').enabled || !row.get('defaultEnabled').value || row.get('defaultType').value !== 'VALUE' || row.invalid) {
            return null;
        }
        const request = this.conversionRequest(i);
        return request ? {...request, columns: [{...request.columns[0], defaultValue: this.defaultValue(row.getRawValue())}]} : null;
    }

    private watchConversionChecks() {
        this.conversionSubscription = new Subscription();
        this.columns.controls.forEach((_, i) => {
            this.watchColumnCheck(i, () => this.conversionRequest(i), this.conversionChecks);
            this.watchColumnCheck(i, () => this.defaultValidationRequest(i), this.defaultChecks);
        });
    }

    private watchColumnCheck(i: number, requestForColumn: () => MappingConversionRequest | null, checks: Record<number, ConversionCheck>) {
        const row = this.columns.at(i);
        const columnId = this.detail.columns[i].logicalColumnId;
        this.conversionSubscription.add(row.valueChanges.pipe(
            startWith(null),
            map(() => requestForColumn()),
            distinctUntilChanged((previous, current) => JSON.stringify(previous) === JSON.stringify(current)),
            switchMap(request => {
                if (!request) {
                    delete checks[columnId];
                    return of(null);
                }
                checks[columnId] = {status: 'checking'};
                return timer(300).pipe(
                    switchMap(() => this.mappings.validateConversions(request)),
                    map(response => ({response, error: null as MappingError})),
                    catchError(error => of({response: null, error: MappingService.error(error)}))
                );
            })
        ).subscribe(outcome => {
            if (!outcome) { return; }
            const result = Array.isArray(outcome.response?.columns)
                ? outcome.response.columns.find(check => check.logicalColumnId === columnId) : undefined;
            const invalid = Object.keys(outcome.error?.fieldErrors ?? {})
                .some(key => key === `columns.${columnId}` || key.startsWith(`columns.${columnId}.`));
            checks[columnId] = outcome.error
                ? {status: invalid ? 'invalid' : 'unavailable', requestError: outcome.error}
                : result && Array.isArray(result.errors) ? {status: result.errors.length ? 'failed' : result.defaultedRecords ? 'defaulted' : result.checkedRecords ? 'passed' : 'empty', result}
                    : {status: 'unavailable', requestError: {code: 'REQUEST_FAILED', message: 'The server did not return a conversion check for this field.'}};
        }));
    }

    conversionErrorMessage(check: ConversionCheck): string {
        const firstError = check.result?.errors[0];
        return check.requestError?.message || (firstError ? `Record ${firstError.recordNumber}: ${firstError.error.message}` : '');
    }

    private draft(): MappingDraft {
        const value = this.form.getRawValue();
        return {
            mappingName: value.mappingName.trim(),
            ...(this.constants.fields.length || this.detail.constants?.length ? {constants: this.constants.value()} : {}),
            targetNamespaceId: value.targetNamespaceId,
            logicalTableName: value.logicalTableName.trim(),
            columns: value.columns.map((c, i) => {
                const original = this.detail.columns[i];
                const configure = c.included && this.canConfigureTarget(original);
                const parameters = this.detail.typeParameters?.[c.targetType];
                const scale = c.targetScale ?? (c.targetType === original.type && original.scale != null ? UNSPECIFIED_SCALE : null);
                const typeChanged = c.targetType !== original.type || c.targetPrecision !== (original.precision ?? null)
                    || c.targetScale !== (original.scale ?? null);
                return {
                    logicalColumnId: c.logicalColumnId, included: c.included,
                    logicalName: c.included ? c.logicalName.trim() : original.logicalName,
                    ...(c.included && this.canSelectRule(original) ? {ruleType: c.ruleType} : {}),
                    ...(configure && typeChanged ? {targetType: c.targetType,
                        ...(parameters ? {targetPrecision: c.targetPrecision ?? -1} : {}),
                        ...(scale == null ? {} : {targetScale: scale})} : {}),
                    ...(configure && c.targetNullable !== original.nullable ? {targetNullable: c.targetNullable} : {}),
                    ...(this.defaultRelevant(i) && c.defaultEnabled
                        ? c.defaultType === 'ERROR' ? {errorAsDefault: true} : {defaultValue: this.defaultValue(c)} : {})
                };
            })
        };
    }

    private normalizeName(name: string, detail: MappingDetail): string {
        const caseSensitive = detail === this.detail ? this.targetNamespace?.caseSensitive ?? detail.namespaceCaseSensitive : detail.namespaceCaseSensitive;
        return caseSensitive ? name.trim() : name.trim().toLowerCase();
    }

    preview() {
        if (!this.canPreview) {
            return;
        }
        const draft = {...this.draft(), adapterId: this.adapterId, expectedRevision: this.detail.revision};
        this.previewDialog.open(this.mappings.previewRelational(this.isCreate
            ? {...draft, targetEntityId: this.draftSourceEntityId ?? this.detail.targetEntityId,
                ...(this.existingTargetEntityId == null ? {} : {existingTargetEntityId: this.existingTargetEntityId}),
                ...(this.draftSourceAllocationId == null ? {} : {sourceAllocationId: this.draftSourceAllocationId})}
            : {...draft, mappingId: this.detail.mappingId}));
    }

    save() {
        if (!this.canSave) {
            return;
        }
        const request: MappingUpdate = {
            ...this.draft(), adapterId: this.adapterId, mappingId: this.detail.mappingId, expectedRevision: this.detail.revision
        };
        this.persist(request);
    }

    private persist(request: MappingUpdate, onSaved: (detail: MappingDetail) => void = detail => this.saved(detail)) {
        this.saving = true;
        this.saveError = null;
        const {mappingId, ...draft} = request;
        const save = this.isCreate ? this.mappings.create({...draft, targetEntityId: this.draftSourceEntityId ?? this.detail.targetEntityId,
            ...(this.existingTargetEntityId == null ? {} : {existingTargetEntityId: this.existingTargetEntityId}),
            ...(this.draftSourceAllocationId == null ? {} : {sourceAllocationId: this.draftSourceAllocationId})}) : this.mappings.update(request);
        this.subscriptions.add(save.subscribe({
            next: onSaved,
            error: error => {
                if (error.status === 0 || error.status >= 500) {
                    this.reconcile(request, onSaved);
                } else {
                    this.saving = false;
                    this.saveError = MappingService.error(error);
                    this.conflict = this.saveError.code === 'REVISION';
                    if (this.saveError.fieldErrors?.mappingName) {
                        this.nameBeforeRename = this.detail.mappingName;
                        this.nameEditing = true;
                    }
                }
            }
        }));
    }

    private saved(detail: MappingDetail) {
        const created = this.isCreate;
        this.isCreate = false;
        this.saving = false;
        this.acceptDetail(detail);
        this.toast.success(created ? 'Mapping created.' : 'Mapping saved.');
        this.refreshCatalog();
        if (created) {
            const route = this.adapterContext
                ? ['/views/adapters', this.adapterId, 'mappings', detail.mappingId]
                : ['/views/mappings', detail.mappingId, 'edit'];
            this.router.navigate(route, {queryParams: this.returnQuery, replaceUrl: true});
        }
    }

    private reconcile(request: MappingUpdate, onSaved: (detail: MappingDetail) => void) {
        const saved = this.isCreate
            ? this.mappings.getMappings().pipe(
                map(response => response.mappings.find(mapping => mapping.mappingName === request.mappingName && mapping.adapterId === request.adapterId)),
                switchMap(mapping => mapping ? this.mappings.getMapping(mapping.mappingId) : of(null)))
            : this.mappings.getMapping(request.mappingId);
        this.subscriptions.add(saved.subscribe({
            next: detail => {
                const matches = detail && !isDocumentMappingDetail(detail) && detail.mappingName === request.mappingName
                    && detail.namespaceId === request.targetNamespaceId
                    && this.normalizeName(detail.logicalTableName, detail) === this.normalizeName(request.logicalTableName, detail)
                    && this.constantsMatch(detail, request)
                    && (this.isCreate ? this.createdColumnsMatch(detail, request) : detail.columns.length === request.columns.length
                    && detail.columns.every(c => {
                        const requested = request.columns.find(r => r.logicalColumnId === c.logicalColumnId);
                        return requested && this.isIncluded(detail, c.logicalColumnId) === requested.included
                            && this.normalizeName(c.logicalName, detail) === this.normalizeName(requested.logicalName, detail)
                            && this.targetSettingsMatch(detail, c, requested, this.detail.columns.find(column => column.logicalColumnId === c.logicalColumnId));
                    }));
                if (matches) {
                    onSaved(detail);
                } else {
                    this.saving = false;
                    this.conflict = !detail || detail.revision !== request.expectedRevision;
                    this.saveError = {code: 'SAVE_UNCONFIRMED', message: 'The save was not confirmed. Your draft is preserved. Review the saved version before trying again.'};
                }
            },
            error: () => {
                this.saving = false;
                this.conflict = true;
                this.saveError = {code: 'SAVE_UNCONFIRMED', message: 'Cannot confirm whether the save completed. Reload the saved version when the connection is available.'};
            }
        }));
    }

    private createdColumnsMatch(detail: MappingDetail, request: MappingUpdate): boolean {
        const included = request.columns.filter(column => column.included);
        const actual = detail.columns.filter(column => this.isIncluded(detail, column.logicalColumnId));
        return (this.existingTargetEntityId == null || detail.targetEntityId === this.existingTargetEntityId)
            && actual.length === included.length && actual.every(column => included.some(row => {
                const source = this.detail.columns.find(field => field.logicalColumnId === row.logicalColumnId);
                return this.normalizeName(column.logicalName, detail) === this.normalizeName(row.logicalName, detail)
                    && this.targetSettingsMatch(detail, column, row, source)
                    && source.physicalReferences.every(reference => column.physicalReferences.some(saved => saved.physicalName === reference.physicalName));
            }));
    }

    private constantsMatch(detail: MappingDetail, request: MappingUpdate): boolean {
        const saved = detail.constants ?? [];
        const requested = request.constants ?? [];
        return saved.length === requested.length && saved.every((constant, i) =>
            (requested[i].logicalColumnId == null || constant.logicalColumnId === requested[i].logicalColumnId)
            && this.normalizeName(constant.logicalName, detail) === this.normalizeName(requested[i].logicalName, detail)
            && constant.value === requested[i].value);
    }

    private targetSettingsMatch(detail: MappingDetail, column: MappingColumn, row: MappingDraft['columns'][number], original: MappingColumn): boolean {
        if (!original || column.nullable !== (row.targetNullable ?? original.nullable)
            || row.ruleType != null && this.savedRuleType(detail, column.logicalColumnId) !== row.ruleType) {
            return false;
        }
        if (row.targetType == null) {
            return column.typeDisplay === original.typeDisplay;
        }
        const physical = original.physicalReferences[0];
        const baseline = row.targetType === original.type ? original : row.targetType === physical?.type ? physical : undefined;
        return column.type === row.targetType
            && (column.precision ?? null) === (row.targetPrecision === -1 ? null : row.targetPrecision ?? baseline?.precision ?? null)
            && (column.scale ?? null) === (row.targetScale === UNSPECIFIED_SCALE ? null : row.targetScale ?? baseline?.scale ?? null);
    }

    get backLink(): (string | number)[] {
        if (this.returnTargetEntityId != null) {
            const entity = this.catalog.entities().get(this.returnTargetEntityId);
            const namespace = entity && this.catalog.namespaces().get(entity.namespaceId);
            return entity && namespace ? ['/views/schema-editing', namespace.name + '.' + entity.name, 'mappings'] : ['/views/schema-editing'];
        }
        if (this.returnSource) {
            return ['/views/mappings/source', this.returnSource.adapterId];
        }
        return this.adapterMappingsLink ?? (this.returnKind ? ['/views/mappings/kind', this.returnKind] : ['/views/mappings']);
    }

    get backQuery() {
        return this.returnTargetEntityId == null && this.returnSource
            ? {sourceNamespace: this.returnSource.namespaceName, sourceTable: this.returnSource.physicalName} : null;
    }

    refreshCatalog() {
        this.refreshError = false;
        this.subscriptions.add(this.catalog.getSnapshot().subscribe({error: () => this.refreshError = true}));
    }

    cancel() {
        if (this.saving) {
            return;
        }
        if (this.backQuery) {
            this.router.navigate(this.backLink, {queryParams: this.backQuery});
        } else {
            this.router.navigate(this.backLink);
        }
    }

    async reloadSaved() {
        if (await this.canDeactivate()) {
            this.reload.next();
        }
    }

    canDeactivate(): boolean | Promise<boolean> {
        return this.saving ? false : !this.dirty || this.confirmDiscard();
    }

    private confirmDiscard(): Promise<boolean> {
        if (!this.confirmation) {
            this.confirmVisible = true;
            this.confirmation = new Promise(resolve => this.resolveConfirmation = resolve);
        }
        return this.confirmation;
    }

    answerConfirmation(discard: boolean) {
        this.confirmVisible = false;
        this.resolveConfirmation?.(discard);
        this.resolveConfirmation = null;
        this.confirmation = null;
    }

    @HostListener('window:beforeunload', ['$event'])
    beforeUnload(event: BeforeUnloadEvent) {
        if (this.dirty || this.saving) {
            event.preventDefault();
            event.returnValue = '';
        }
    }

    ngOnDestroy() {
        this.resetConversionChecks();
        this.answerConfirmation(false);
        this.subscriptions.unsubscribe();
        this.fieldSubscriptions.unsubscribe();
        this.summaryRequest?.unsubscribe();
        this.sidebar.close();
        this.breadcrumbs.hide();
    }
}
