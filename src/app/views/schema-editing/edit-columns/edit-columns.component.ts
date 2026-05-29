import {Component, computed, effect, HostListener, inject, Injector, input, Input, OnDestroy, OnInit, signal, Signal, WritableSignal} from '@angular/core';
import * as $ from 'jquery';
import {CrudService, IdentityAction} from '../../../services/crud.service';
import {
    FieldType,
    IndexMethodModel,
    IndexModel,
    IndexParameterModel,
    ModifyPartitionRequest,
    PartitionFunctionModel,
    PartitioningRequest,
    PolyType,
    RelationalResult,
    TableConstraint,
    UiColumnDefinition
} from '../../../components/data-view/models/result-set.model';
import {ToastDuration, ToasterService} from '../../../components/toast-exposer/toaster.service';
import {UntypedFormControl, UntypedFormGroup, Validators} from '@angular/forms';
import {ColumnRequest, ConstraintRequest, EditTableRequest, MaterializedRequest, Method, RefreshRequest} from '../../../models/ui-request.model';
import {DbmsTypesService} from '../../../services/dbms-types.service';
import {AdapterModel, AdapterType, PlacementType} from '../../adapters/adapter.model';
import {Observable, Subscription} from 'rxjs';
import {ForeignKey, Uml} from '../../uml/uml.model';
import {CatalogService} from '../../../services/catalog.service';
import {AllocationEntityModel, AllocationPartitionModel, AllocationPlacementModel, ConstraintModel, ConstraintType, DeployMode, EntityModel, EntityType, IdentityColumnOptions, IdentityMode, IdentitySequenceState, NamespaceModel, TableModel} from '../../../models/catalog.model';
import {map} from 'rxjs/operators';
import {Router} from '@angular/router';
import {ConfigService} from '../../../services/config.service';
import {WebSocket} from '../../../services/webSocket';
import {IdentityOptionsComponent} from '../identity-options/identity-options.component';

const INITIAL_TYPE = 'BIGINT';
const tabs = ['column', 'constraint', 'foreign', 'fresh', 'index', 'placement', 'statistics'] as const;
type Tabs = (typeof tabs)[number]; // returns the type of any element in the tabs array


@Component({
    selector: 'app-edit-columns',
    templateUrl: './edit-columns.component.html',
    styleUrls: ['./edit-columns.component.scss']
})

export class EditColumnsComponent implements OnInit, OnDestroy {

    @Input() set entityIn(entity: EntityModel) {
        this.entity.set(entity as TableModel);
    }

    @Input() set route(currentRoute: string) {
        this.currentRoute.set(currentRoute);
    }

    currentTab = input.required<string>();

    activeTab = computed<Tabs>(() =>
        (tabs.includes(this.currentTab() as Tabs) ? this.currentTab() : 'column') as Tabs
    );

    public readonly _crud = inject(CrudService);
    public readonly _types = inject(DbmsTypesService);
    public readonly _catalog = inject(CatalogService);
    private readonly _toast = inject(ToasterService);
    private readonly _router = inject(Router);
    private readonly _config = inject(ConfigService);

    readonly entity: WritableSignal<TableModel> = signal(null);

    @Input()
    readonly namespace: Signal<NamespaceModel>;

    readonly currentRoute: WritableSignal<string> = signal('');

    @Input()
    readonly placements: Signal<AllocationPlacementModel[]>;

    @Input()
    readonly partitions: Signal<AllocationPartitionModel[]>;

    @Input()
    readonly allocations: Signal<AllocationEntityModel[]>;

    @Input()
    readonly stores: Signal<AdapterModel[]>;

    @Input()
    readonly addableStores: Signal<AdapterModel[]>;

    foreignKeys: ForeignKey[] = [];

    entityTitle = computed(() => {
        switch (this.entity().entityType) {
            case EntityType.VIEW:
                return `${this.entity().name} (View)`;
            case EntityType.MATERIALIZED_VIEW:
                return `${this.entity().name} (Materialized View)`;
        }
        return this.entity().name;
    });
    synchronizedMaterializedSource = computed(() => this._catalog.getSynchronizedSourceFullName(this.entity()));
    canModifyEntity = computed(() => this.entity()?.modifiable !== false);
    readonly loading = signal(false);
    readonly showRefreshSummaryModal = signal(false);
    readonly showSynchronizedRefreshPromptModal = signal(false);
    readonly showDataRefreshConfirmModal = signal(false);
    readonly showDeletedSourceMaterializationModal = signal(false);
    readonly deletedSourceMaterializationMessage = signal('');
    readonly dataRefreshRowCount = signal<number | null>(null);
    readonly refreshChangeDescriptions = signal<string[]>([]);
    readonly refreshSummaryTrigger = signal<string | null>(null);
    private readonly webSocket = new WebSocket();
    private pendingRefreshTrigger: string | null = null;
    private pendingConfirmedRefreshTrigger: string | null = null;
    types: PolyType[] = [];
    editColumn = -1;
    createColumn = new UiColumnDefinition(-1, '', false, true, 'text', '', null, null, null);
    confirm = -1;
    protected readonly supportsIdentity = UiColumnDefinition.supportsIdentity;
    protected readonly identityOptionsValid = IdentityOptionsComponent.isValid;
    protected readonly identityIntegerValid = IdentityOptionsComponent.isInteger;
    protected identityTarget: {entityId: number; column: UiColumnDefinition};
    protected identityState: IdentitySequenceState;
    protected identityOptions: IdentityColumnOptions;
    protected identityMode: IdentityMode;
    protected identityNextValue = '';
    protected identityBusy = false;
    readonly oldColumns: Signal<Map<string, UiColumnDefinition>>;
    updateColumn = new UntypedFormGroup({name: new UntypedFormControl('')});

    readonly constraints: Signal<ConstraintModel[]>;
    confirmConstraint = -1;
    newPrimaryKey: UiColumnDefinition[];

    uniqueConstraintName = '';
    proposedConstraintName = 'constraintName';
    isUniqueConstraintEnforced = false;
    isForeignKeyEnforced = false;

    readonly indexHeaders: WritableSignal<string[]> = signal([]);
    readonly indexDefinitions: WritableSignal<string[][]> = signal([]);
    readonly hasPolyIndex = computed(() => this.indexDefinitions().some(idx => idx[2] === 'Polypheny-DB'));
    newIndexCols = new Map<string, boolean>();
    selectedStoreForIndex: AdapterModel;
    newIndexForm: UntypedFormGroup;
    indexSubmitted = false;
    proposedIndexName = 'indexName';
    addingIndex = false;
    isPolyIndexEnabled = signal(false);

    materializedInfo: any;

    //data placement handling
    readonly availableStoresForIndexes: Signal<AdapterModel[]>;
    selectedStore: AdapterModel;


    columnPlacement: UntypedFormGroup;
    placementMethod: Method;
    isAddingPlacement = false;

    //partition handling
    partitionTypes: string[];
    partitioningRequest: PartitioningRequest = new PartitioningRequest();
    isMergingPartitions = false;
    partitionsToModify: { partitionName: string, selected: boolean }[];
    partitionFunctionParams: PartitionFunctionModel;
    fieldTypes: typeof FieldType = FieldType;

    subscriptions = new Subscription();

    placementModal = false;
    partitioningModal = false;
    partitionFunctionModal = false;


    public readonly EntityType = EntityType;

    protected readonly Method = Method;

    protected readonly PlacementType = PlacementType;

    protected readonly ConstraintType = ConstraintType;

    constructor(private injector: Injector) {
        this.newIndexForm = new UntypedFormGroup({
            name: new UntypedFormControl('', this._crud.getNameValidator()),
            method: new UntypedFormControl('')
        });
        this.setupMethodChangeListener();

        this.oldColumns = computed(() => {
            const catalog = this._catalog.listener();
            if (!this.entity) {
                return new Map();
            }

            const entity = this.entity();
            if (!entity) {
                return new Map();
            }
            const columns = this._catalog.getColumns(entity.id);
            if (!columns) {
                return new Map();
            }

            return new Map(columns.map(c => {
                const columnIds = this._catalog.getPrimaryKey(c.entityId)?.columnIds || [];
                return UiColumnDefinition.fromModel(c, columnIds);
            }).map(c => [c.name, c]));
        });

        effect(() => {
            const catalog = this._catalog.listener();
            const oldColumns = this.oldColumns();
            if (!oldColumns) {
                return;
            }

            if (!this.entity || !this.entity()) {
                return;
            }
            const entity = this.entity();
            const colValues = Array.from(oldColumns.values());

            this.newIndexCols = new Map(colValues.map(c => [c.name, false]));
            this.partitioningRequest.column = colValues.length > 0 ? colValues[0].name : '';
            this.newPrimaryKey = Array.from(oldColumns.values()).map(x => Object.assign({}, x));
        });

        this.constraints = computed(() => {
            const catalog = this._catalog.listener();

            if (!this.entity || !this.entity()) {
                return [];
            }

            return catalog.getConstraints(this.entity().id) || [];
        });

        this._types.getTypes().subscribe(
            (type: PolyType[]) => {
                this.types = type;
                this.createColumn.dataType = INITIAL_TYPE;
            }
        );

        this.availableStoresForIndexes = computed(() => {

            if (!this.stores || !this.stores()) {
                return [];
            }
            const stores = this.stores();
            const placements = this.placements()?.map(p => p.adapterId);
            if (!placements) {
                return [];
            }
            let locations = Array.from(stores).filter(store => placements.includes(store.id));
            if (this.isPolyIndexEnabled()) {
                const adapterModel = new AdapterModel('Polypheny-DB', 'POLYPHENY', new Map(), false, AdapterType.SOURCE, DeployMode.ALL );
                adapterModel.indexMethods = [new IndexMethodModel('hash', 'Hash')];
                locations = [adapterModel, ...locations];
            }
            return locations;
        });

        effect(() => {
            if (!this.currentRoute || !this.currentRoute()) {
                return;
            }

            this.getUml();

            const entity = this.entity();
            if (!!entity) {
                if (entity.entityType === EntityType.MATERIALIZED_VIEW) {
                    this.subscribeMaterializedInfo();
                }
            }

            this.initNewIndexValues();
        });

        this.subscribeIndexes();

        effect(() => {
            if (!this.availableStoresForIndexes || !this.availableStoresForIndexes()) {
                return;
            }
            const stores = this.availableStoresForIndexes();

            if (stores?.length > 0) {
                this.selectedStoreForIndex = stores[0];
                this.newIndexForm.controls['method'].setValue(this.availableIndexMethods[0]?.name ?? '');
            } else {
                this.selectedStoreForIndex = null;
            }
        }, {injector: this.injector});

        this._config.getConfig('runtime/uniqueConstraintEnforcement').subscribe(res => {
            this.isUniqueConstraintEnforced = res.value;
        });
        this._config.getConfig('runtime/foreignKeyEnforcement').subscribe(res => {
            this.isForeignKeyEnforced = res.value;
        });
        this._config.getConfig('runtime/polystoreIndexesEnabled').subscribe(res => {
            this.isPolyIndexEnabled.set(res.value);
        });

    }

    ngOnInit() {
        this.initWebsocket();
        this.getPartitionTypes();
        this.getGeneratedNames();

        if (this.entity()) {
            if (this.entity().entityType === EntityType.MATERIALIZED_VIEW) {
                this.subscribeMaterializedInfo();
            }
        }
    }

    ngOnDestroy() {
        $(document).off('click');
        this.subscriptions.unsubscribe();
        this.webSocket.close();
    }


    private initWebsocket() {
        const sub = this.webSocket.onMessage().subscribe({
            next: (result: RelationalResult) => {
                this.loading.set(false);
                if (result?.error) {
                    this._toast.exception(result);
                    return;
                }

                this.handleSynchronizedRefreshFeedback(result);
            },
            error: () => {
                this.loading.set(false);
                this._toast.error('Could not refresh the synchronized materialization.');
            }
        });
        this.subscriptions.add(sub);
    }

    //see https://medium.com/claritydesignsystem/1b66d45b3e3d
    @HostListener('window:click', ['$event.target'])
    onClick(targetElement: string) {
        const self = this;
        if ($(targetElement).parents('.editing').length === 0) {
            self.editColumn = -1;
        }
    }

    isEntityType(type: EntityType): Signal<boolean> {
        return computed(() => this.entity()?.entityType === type);
    }


    columnValidation(columnName: string, editing: string = null) {
        if (editing) {
            if (Array.from(this.oldColumns().values()).filter((h) => h.name.toLowerCase() === columnName.toLowerCase() &&
                h.name.toLowerCase() !== editing.toLowerCase()).length > 0) {
                return 'is-invalid';
            }
        } else {
            if (Array.from(this.oldColumns().values()).filter((h) => h.name.toLowerCase() === columnName.toLowerCase()).length > 0) {
                return 'is-invalid';
            }
        }
        return this._crud.getValidationClass(columnName);
    }

    editCol(i: number, col: UiColumnDefinition, e = null) {
        if (e.target.id === 'delete') {
            return;
        }
        if (!this.canModifyEntity()) {
            return;
        }
        if (this.editColumn !== i) {
            if (col.defaultValue === undefined) {
                col.defaultValue = null;
            }
            this.updateColumn = new UntypedFormGroup({
                name: new UntypedFormControl(col.name, Validators.required),
                oldName: new UntypedFormControl(col.name),
                nullable: new UntypedFormControl(col.nullable),
                dataType: new UntypedFormControl(col.dataType),
                collectionsType: new UntypedFormControl(col.collectionsType),
                precision: new UntypedFormControl(col.precision),
                scale: new UntypedFormControl(col.scale),
                dimension: new UntypedFormControl(col.dimension),
                cardinality: new UntypedFormControl(col.cardinality),
                defaultValue: new UntypedFormControl({value: col.defaultValue, disabled: col.defaultValue === null})
            });
            this.editColumn = i;
        }
    }

    subscribeMaterializedInfo() {

        this._crud.getMaterializedInfo(new EditTableRequest(this.namespace().id, this.entity().id)).subscribe(
            res => this.materializedInfo = res
        );
    }

    updateMaterialized() {
        const req = new MaterializedRequest(this.entity().id);
        this._crud.updateMaterialized(req).subscribe({
            next: (res: RelationalResult) => {
                //this.subscribeMaterializedInfo();
                if (res.error) {
                    this._toast.exception(res, 'Could not update materialized view:');
                } else {
                    this._toast.success('Materialized view was updated', res.query, 'Updated');
                }
            }, error: err => {
                this._toast.error('Could not update materialized view due to an error on the server.', null, ToastDuration.INFINITE);
                console.log(err);
            }
        });
    }


    updateMaterializedColumn(oldCol: UiColumnDefinition, newName) {
        if (!this.canModifyEntity()) {
            return;
        }
        const newCol = Object.assign({}, oldCol);
        newCol.name = newName;
        const req = new ColumnRequest(this.entity().id, oldCol, newCol, true, 'MATERIALIZED');

        this._crud.updateColumn(req).subscribe({
            next: (res: RelationalResult) => {
                this.editColumn = -1;
                //this._catalog.updateIfNecessary();
                if (res.error) {
                    this._toast.exception(res, 'Could not update column:');
                } else {
                    this._toast.success('The column was renamed.', res.query, 'column saved');
                }
            }, error: err => {
                this._toast.error('Could not save column due to an error on the server.', null, ToastDuration.INFINITE);
                console.log(err);
            }
        });
    }


    saveCol() {
        if (!this.canModifyEntity()) {
            return;
        }
        if (!this._crud.nameIsValid(this.updateColumn.controls['name'].value)) {
            this._toast.warn(this._crud.invalidNameMessage('column'), 'invalid column name');
            return;
        }
        if (Array.from(this.oldColumns().values()).filter((h) => h.name === this.updateColumn.controls['name'].value && h.name !== this.updateColumn.controls['oldName'].value).length > 0) {
            this._toast.warn('This column name already exists', 'invalid column name');
            return;
        }
        const oldColumn = this.oldColumns().get(this.updateColumn.controls['oldName'].value);

        const newColumn = new UiColumnDefinition(
            null,
            this.updateColumn.controls['name'].value,
            oldColumn.primary,
            this.updateColumn.controls['nullable'].value,
            this.updateColumn.controls['dataType'].value,
            this.updateColumn.controls['collectionsType'].value,
            this.updateColumn.controls['precision'].value,
            this.updateColumn.controls['scale'].value,
            this.updateColumn.controls['defaultValue'].value,
            this.updateColumn.controls['dimension'].value || -1,
            this.updateColumn.controls['cardinality'].value || -1
        );
        if (!this._types.supportsPrecision(newColumn.dataType) && newColumn.precision !== null) {
            newColumn.precision = null;
        }
        if (!this._types.supportsScale(newColumn.dataType) && newColumn.scale !== null) {
            newColumn.scale = null;
        }
        newColumn.elementsNullable = oldColumn.elementsNullable;
        const req = new ColumnRequest(this.entity().id, oldColumn, newColumn);
        this._crud.updateColumn(req).subscribe({
            next: (res: RelationalResult) => {
                this.editColumn = -1;
                //this._catalog.updateIfNecessary();
                if (res.error) {
                    this._toast.exception(res, 'Could not update column:');
                    console.log(res);
                } else {
                    this._toast.success('The new column was saved.', res.query, 'column saved');
                }
            }, error: err => {
                this._toast.error('Could not save column due to an error on the server.', null, ToastDuration.INFINITE);
                console.log(err);
            }
        });
    }

    protected isIdentityEligible(column: UiColumnDefinition): boolean {
        return !!column.identity || (!column.nullable && column.defaultValue == null);
    }

    protected openIdentitySettings(column: UiColumnDefinition): void {
        if (!this._catalog.supportsIdentityColumns() || !this.isIdentityEligible(column)) {
            return;
        }
        this.identityTarget = {entityId: this.entity().id, column};
        this.identityState = undefined;
        this.identityNextValue = '';
        this.loadIdentitySequence();
    }

    protected closeIdentitySettings(): void {
        this.identityTarget = undefined;
        this.identityBusy = false;
    }

    protected loadIdentitySequence(): void {
        const target = this.identityTarget;
        this.identityBusy = true;
        this.subscriptions.add(this._crud.getIdentitySequence(target.entityId, target.column.id).subscribe({
            next: state => {
                if (this.identityTarget !== target) {
                    return;
                }
                this.identityState = state;
                this.identityOptions = state.identity ? {...state.identity} : {mode: 'BY_DEFAULT', cycle: false};
                this.identityMode = this.identityOptions.mode;
                this.identityBusy = false;
            },
            error: () => {
                if (this.identityTarget === target) {
                    this.identityBusy = false;
                    this._toast.error('Could not load the auto-increment settings.');
                }
            }
        }));
    }

    protected configureIdentity(action: IdentityAction): void {
        const {entityId, column} = this.identityTarget;
        const options = action === 'SET_MODE' ? {...this.identityOptions, mode: this.identityMode} : this.identityOptions;
        this.saveIdentityChange(this._crud.configureIdentityColumn(entityId, column.id, action, options));
    }

    protected restartIdentitySequence(): void {
        const {entityId, column} = this.identityTarget;
        this.saveIdentityChange(this._crud.restartIdentitySequence(entityId, column.id, this.identityNextValue.trim()), true);
    }

    private saveIdentityChange(result: Observable<RelationalResult>, restart = false): void {
        const target = this.identityTarget;
        this.identityBusy = true;
        this.subscriptions.add(result.subscribe({
            next: response => {
                if (this.identityTarget !== target) {
                    return;
                }
                this.identityBusy = false;
                if (response.error) {
                    this._toast.exception(response, 'Could not update auto-increment');
                    return;
                }
                if (restart) {
                    this.identityNextValue = '';
                }
                this.loadIdentitySequence();
            },
            error: error => {
                if (this.identityTarget === target) {
                    this.identityBusy = false;
                    this._toast.error('Could not update auto-increment.', typeof error.error === 'string' ? error.error : null);
                }
            }
        }));
    }

    addColumn() {
        if (!this.canModifyEntity()) {
            return;
        }
        if (this.createColumn.name === '') {
            this._toast.warn('Please provide a name for the new column.', 'missing column name');
            return;
        }
        if (!this._crud.nameIsValid(this.createColumn.name)) {
            this._toast.warn(this._crud.invalidNameMessage('column'), 'invalid column name');
            return;
        }
        if (Array.from(this.oldColumns().values()).filter((h) => h.name === this.createColumn.name).length > 0) {
            this._toast.warn('There already exists a column with this name', 'invalid column name');
            return;
        }
        if (!this._types.supportsPrecision(this.createColumn.dataType) && this.createColumn.precision !== null) {
            this.createColumn.precision = null;
        }
        if (!this._types.supportsScale(this.createColumn.dataType) && this.createColumn.scale !== null) {
            this.createColumn.scale = null;
        }
        if (this.createColumn.identity && !this._catalog.supportsIdentityColumns()) {
            this._toast.warn('The connected database does not support auto-increment.');
            return;
        }
        if (!IdentityOptionsComponent.isValid(this.createColumn.identity)) {
            this._toast.warn('Enter whole numbers and use an increment other than zero.', 'Invalid auto-increment options');
            return;
        }
        const req = new ColumnRequest(this.entity().id, null, this.createColumn);
        this._crud.createColumn(req).subscribe({
            next: (res: RelationalResult) => {
                if (res.error === undefined) {
                    //this._catalog.updateIfNecessary();
                    this.createColumn.name = '';
                    this.createColumn.nullable = true;
                    this.createColumn.dataType = INITIAL_TYPE;
                    this.createColumn.collectionsType = '';
                    this.createColumn.precision = null;
                    this.createColumn.scale = null;
                    this.createColumn.defaultValue = null;
                    this.createColumn.setIdentityEnabled(false);
                } else {
                    this._toast.exception(res, null, 'server error', ToastDuration.INFINITE);
                }
            }, error: err => {
                this._toast.error('An error occurred on the server.', null, ToastDuration.INFINITE);
                console.log(err);
            }
        });
    }

    dropColumn(col: UiColumnDefinition) {
        if (!this.canModifyEntity()) {
            return;
        }
        this._crud.dropColumn(new ColumnRequest(this.entity().id, col)).subscribe({
            next: (result: RelationalResult) => {
                //this._catalog.updateIfNecessary();
                //this.getPlacementsAndPartitions();
                this.confirm = -1;
                if (result.error) {
                    this._toast.exception(result, 'Could not delete column:', 'server error', ToastDuration.INFINITE);
                }
            }, error: err => {
                this._toast.error('Could not delete column.', null, ToastDuration.INFINITE);
                console.log(err);
            }
        });
    }

    getUml() {
        this.foreignKeys = [];
        const entity = this.entity();
        if (!this.namespace || !entity) {
            this.foreignKeys = null;
            return;
        }
        const fullEntityName = this._catalog.getFullEntityName(entity.id);
        this._crud.getUml(new EditTableRequest(this.namespace().id)).subscribe({
            next: (uml: Uml) => {

                const fks = new Map<string, ForeignKey>();

                uml.foreignKeys.forEach((v, k) => {
                    if ((v.sourceSchema + '.' + v.sourceTable) === fullEntityName) {
                        if (fks.has(v.fkName)) {
                            const fk = fks.get(v.fkName);
                            fk.targetColumn = fk.targetColumn + ', ' + v.targetColumn;
                            fk.sourceColumn = fk.sourceColumn + ', ' + v.sourceColumn;
                        } else {
                            fks.set(v.fkName, v);
                        }
                        this.foreignKeys = [...fks.values()];
                    }
                });
            }, error: err => {
                console.log(err);
            }
        });
    }


    dropConstraint(id: number) {
        if (!this.canModifyEntity()) {
            return;
        }
        const constraint = this._catalog.getConstraint(id);
        this._crud.dropConstraint(new ConstraintRequest(this.entity().id, new TableConstraint(id, constraint.name, constraint.type))).subscribe({
            next: (result: RelationalResult) => {
                if (result.error) {
                    this._toast.exception(result, null, 'constraint error');
                } else {
                    this.getUml();
                }
            }, error: err => {
                console.log(err);
            }
        });
    }

    updatePrimaryKey() {
        if (!this.canModifyEntity()) {
            return;
        }
        const pk = new TableConstraint(-1, 'PRIMARY KEY');
        this.newPrimaryKey.forEach((v, k) => {
            if (v.primary) {
                pk.addColumn(v.name);
            }
        });
        const constraintRequest = new ConstraintRequest(this.entity().id, pk);
        this._crud.createPrimaryKey(constraintRequest).subscribe({
            next: (res: RelationalResult) => {
                if (!res.error) {
                    this._toast.success('The primary key was updated.', res.query, 'updated primary key');
                } else {
                    this._toast.exception(res, null, 'primary key error', ToastDuration.INFINITE);
                }
            }, error: err => {
                this._toast.error('Could not update primary key.', null, ToastDuration.INFINITE);
                console.log(err);
            }
        });
    }

    addUniqueConstraint() {
        if (!this.canModifyEntity()) {
            return;
        }
        if (this.uniqueConstraintName === '') {
            if (!this.proposedConstraintName) {
                this._toast.warn('Please provide a name for the unique constraint.', 'constraint name');
                return;
            } else {
                this.uniqueConstraintName = this.proposedConstraintName;
            }
        }
        if (!this._crud.nameIsValid(this.uniqueConstraintName)) {
            this._toast.warn(this._crud.invalidNameMessage('unique constraint'), 'invalid constraint name');
            return;
        }
        const constraint = new TableConstraint(-1, this.uniqueConstraintName, 'UNIQUE');
        let counter = 0;
        this.oldColumns().forEach((v, k) => {
            if (v.unique) {
                constraint.addColumn(v.name);
                counter++;
            }
        });
        if (counter === 0) {
            this._toast.warn('Please select at least one column that should be part of the unique constraint.', 'unique constraint');
            return;
        }
        const constraintRequest = new ConstraintRequest(this.entity().id, constraint);
        this._crud.createUniqueConstraint(constraintRequest).subscribe({
            next: (res: RelationalResult) => {
                if (!res.error) {
                    this._toast.success('The unique constraint was successfully created', res.query, 'added constraint');
                    this.uniqueConstraintName = '';
                    this.getGeneratedNames();
                    this.oldColumns().forEach((v, k) => {
                        v.unique = false;
                    });
                } else {
                    this._toast.exception(res, null, 'unique constraint error', ToastDuration.INFINITE);
                }
            }, error: err => {
                this._toast.error('Could not add unique constraint.', null, ToastDuration.INFINITE);
                console.log(err);
            }
        });
    }

    assignDefault(col: any, isFormGroup: boolean) {
        if (isFormGroup) {
            if (this._types.isNumeric(col.controls['dataType'].value)) {
                col.controls['defaultValue'].setValue(0);
            } else if (this._types.isBoolean(col.controls['dataType'].value)) {
                col.controls['defaultValue'].setValue(false);
            } else {
                col.controls['defaultValue'].setValue('');
            }
        } else {
            if (this._types.isNumeric(col.dataType)) {
                col.defaultValue = 0;
            } else if (this._types.isBoolean(col.dataType)) {
                col.defaultValue = false;
            } else {
                col.defaultValue = '';
            }
        }
    }

    triggerDefaultNull(col: UiColumnDefinition = null) {
        if (col === null) {//when updating a column
            if (this.updateColumn.controls['defaultValue'].value === null) {
                this.updateColumn.controls['defaultValue'].enable();
                this.assignDefault(this.updateColumn, true);
            } else {
                this.updateColumn.controls['defaultValue'].setValue(null);
                this.updateColumn.controls['defaultValue'].disable();
            }
        } else {//if col !== null: when inserting a new column
            if (col.defaultValue === null) {
                this.assignDefault(col, false);
            } else {
                col.defaultValue = null;
            }
        }
    }

    changeNullable(col: UiColumnDefinition = null) {
        if (col === null) {//when updating a column
            if (this.updateColumn.controls['defaultValue'].value === null && this.updateColumn.controls['nullable'].value === false) {
                this.updateColumn.controls['defaultValue'].enable();
                this.assignDefault(this.updateColumn, true);
            }
        } else {//if col !== null: when inserting a new column
            if (col.defaultValue === null && col.nullable === false) {
                this.assignDefault(col, false);
            }
        }
    }

    subscribeIndexes() {
        effect(() => {
            const entity = this.entity();
            const namespace = this.namespace();
            if (!entity || !namespace) {
                return;
            }
            this._crud.getIndexes(new EditTableRequest(namespace.id, entity.id)).pipe(map(r => r as RelationalResult)).subscribe(
                res => {
                    this.indexHeaders.set(res.header.map(h => h?.name));
                    this.indexDefinitions.set(res.data);
                }
            );
        }, {injector: this.injector});
    }


    initNewIndexValues() {
        const availableStores = this.availableStoresForIndexes;
        if (availableStores()?.length > 0) {
            this.selectedStoreForIndex = availableStores()[0];
            if (this.selectedStoreForIndex.indexMethods && this.selectedStoreForIndex.indexMethods.length > 0) {
                this.newIndexForm.controls['method'].setValue(this.availableIndexMethods[0]?.name ?? '');
            }
        } else {
            this.selectedStoreForIndex = null;
            this.newIndexForm.controls['method'].setValue('');
        }
    }

    onSelectingIndexStore(store: AdapterModel) {
        this.selectedStoreForIndex = store;
        this.newIndexForm.controls['method'].setValue(this.availableIndexMethods[0]?.name ?? '');
    }

    initPlacementModal(method: Method, placement: AllocationPlacementModel) {
        if (!this.canModifyEntity()) {
            return;
        }
        const preselect = placement ? this._catalog.getAllocColumns(placement.id) : [];
        this.placementMethod = method;

        if (placement) {
            this.selectedStore = this._catalog.getAdapter(placement.adapterId);
        }

        if (!this.selectedStore) {
            return;
        }
        this.columnPlacement = new UntypedFormGroup({});

        this.oldColumns().forEach((v, k) => {
            let state = true;
            if (preselect.length > 0 && !preselect.some(e => e.id === v.id)) {
                state = false;
            }
            this.columnPlacement.addControl(v.name, new UntypedFormControl(state));
        });
        this.placementModal = true;
    }

    clearPlacementModal() {
        this.selectedStore = null;
    }

    selectAllColumns(selectAll: boolean) {
        this.oldColumns().forEach((v, k) => {
            this.columnPlacement.get(v.name).setValue(selectAll);
        });
    }

    addPlacement() {
        if (!this.canModifyEntity()) {
            return;
        }
        const cols = [];
        for (const [k, v] of Object.entries(this.columnPlacement.value)) {
            if (v) {
                cols.push(k);
            }
        }
        this.isAddingPlacement = true;
        this._crud.addDropPlacement(this.namespace().id, this.entity().id, this.selectedStore.name, this.placementMethod, cols).subscribe({
            next: (res: RelationalResult) => {
                if (res.error) {
                    this._toast.exception(res);
                } else {
                    if (this.placementMethod === Method.ADD) {
                        this._toast.success('Added placement on store ' + this.selectedStore.name, res.query, 'Added placement');
                    } else if (this.placementMethod === Method.MODIFY) {
                        this._toast.success('Modified placement on store ' + this.selectedStore.name, res.query, 'Modified placement');
                    }
                }
                this.selectedStore = null;
            }, error: err => {
                this._toast.error('Could not ' + this.placementMethod.toLowerCase() + ' placement on store ' + this.selectedStore.name);
            }
        }).add(() => {
            this.isAddingPlacement = false;
            this.placementModal = false;
        });
    }

    dropPlacement(adapterId: number) {
        if (!this.canModifyEntity()) {
            return;
        }
        const store = <AdapterModel>this._catalog.getAdapter(adapterId);
        this._crud.addDropPlacement(this.namespace().id, this.entity().id, store.name, Method.DROP).subscribe({
            next: (res: RelationalResult) => {
                if (res.error) {
                    this._toast.exception(res);
                } else {
                    this._toast.success('Dropped placement on store ' + store.name, res.query, 'Dropped placement');
                }
            }, error: err => {
                this._toast.error('Could not drop placement on store ' + store.name, 'Error');
            }
        });
    }

    getPartitionTypes() {
        this._crud.getPartitionTypes().subscribe({
            next: (res: string[]) => {
                this.partitionTypes = res;
            },
            error: err => {
                console.log(err);
            }
        });
    }

    /**
     * Whether the table is partitioned
     */
    isPartitioned() {
        return this.placements()?.filter(p => p.partitionType).length > 1;
    }

    getPartitionFunctionModel() {
        if (!this.canModifyEntity()) {
            return;
        }
        if (this.partitioningRequest.method === 'NONE') {
            this._toast.warn('Please select a partitioning method.');
            return;
        }
        this.partitioningRequest.schemaName = this.namespace().name;
        this.partitioningRequest.tableName = this.entity().name;
        this._crud.getPartitionFunctionModel(this.partitioningRequest).subscribe({
            next: (res: PartitionFunctionModel) => {
                this.partitionFunctionParams = res;
                if (this.partitionFunctionParams.error) {
                    this._toast.warn(this.partitionFunctionParams.error);
                } else {
                    this.partitionFunctionModal = true;
                }
            }, error: err => {
                this.partitionFunctionParams = null;
                this._toast.error('Could not get partitionFunctionParams');
                console.log(err);
            }
        });
    }

    /**
     * Horizontally partition a table
     */
    partitionTable() {
        if (!this.canModifyEntity()) {
            return;
        }
        this._crud.partitionTable(this.partitionFunctionParams).subscribe({
            next: (res: RelationalResult) => {
                if (res.error) {
                    this._toast.exception(res);
                    console.log(res.query);
                } else {
                    this._toast.success('Partitioned table', res.query);
                }
                this.partitionFunctionModal = false;
            }, error: err => {
                this._toast.error(err);
            }
        });
    }

    mergePartitions() {
        if (!this.canModifyEntity()) {
            return;
        }
        //const split = this.tableId.split('\.');
        const request = new PartitioningRequest(this.namespace().name, this.entity().name);
        this.isMergingPartitions = true;
        this._crud.mergePartitions(request).subscribe({
            next: res => {
                const result = <RelationalResult>res;
                if (!result.error) {
                    this._toast.success('Merged partitions ');
                } else {
                    this._toast.exception(result);
                }
            }, error: err => {
                this._toast.error('Could not merge partitions');
                console.log(err);
            }
        }).add(() => {
            this.isMergingPartitions = false;
        });
    }

    modifyPartitioning() {
        if (!this.canModifyEntity()) {
            return;
        }
        const partitions = [];
        for (let i = 0; i < this.partitionsToModify.length; i++) {
            if (this.partitionsToModify[i].selected) {
                partitions.push(this.partitionsToModify[i].partitionName);
            }
        }
        //const split = this.tableId.split('\.');
        const request = new ModifyPartitionRequest(this.namespace().name, this.entity().name, partitions, this.selectedStore.name);
        this._crud.modifyPartitions(request).subscribe({
            next: (res: RelationalResult) => {
                if (!res.error) {
                    this.partitioningModal = false;
                    this._toast.success('Modified partitions');
                } else {
                    this._toast.exception(res);
                    console.log(res.query);
                }
            }, error: err => {
                this._toast.error('Could not modify the partitioning');
            }
        });
    }

    initPartitioningModal(adapterId: number, partitions: AllocationPartitionModel[]) {
        if (!this.canModifyEntity()) {
            return;
        }
        const store = <AdapterModel>this._catalog.getAdapter(adapterId);
        this.partitionsToModify = [];

        const selectedPartId = partitions.map(p => p.id);
        for (const [i, partition] of this.partitions().entries()) {
            this.partitionsToModify.push({
                partitionName: partition.name,
                selected: selectedPartId.includes(partition.id)
            });
        }

        this.selectedStore = store;
        this.partitioningModal = true;
    }

    clearPartitioningModal() {
        this.selectedStore = null;
    }

    selectAllPartitions(select: boolean) {
        for (const p of this.partitionsToModify) {
            p.selected = select;
        }
    }

    dropIndex(index: string) {
        if (!this.canModifyEntity()) {
            return;
        }
        this._crud.dropIndex(new IndexModel(this.namespace().id, this.entity().id, index, null, null, null)).subscribe({
            next: (res: RelationalResult) => {
                if (!res.error) {
                    //this._catalog.updateIfNecessary();
                } else {
                    this._toast.exception(res, 'Could not drop index:');
                }
            }, error: err => {
                console.log(err);
            }
        });
    }

    addIndex() {
        if (!this.canModifyEntity()) {
            return;
        }
        this.indexSubmitted = true;
        const newCols: number[] = [];
        for (const [k, v] of Object.entries(this.newIndexCols)) {
            if (v) {
                newCols.push(this.oldColumns().get(k)?.id);
            }
        }
        if (this.newIndexForm.controls['method'].valid && this.newIndexForm.controls['name'].errors && newCols.length > 0) {
            this.newIndexForm.controls['name'].setValue(this.proposedIndexName);
        }
        if (this.newIndexForm.valid && newCols.length > 0 && this.selectedStoreForIndex != null) {
            const i = this.newIndexForm.value;
            const indexOptions: {[key: string]: string} = {};
            for (const param of this.selectedIndexMethodParams) {
                if (i[param.name] !== undefined && i[param.name] !== null) {
                    indexOptions[param.name] = String(i[param.name]);
                }
            }
            const index = new IndexModel(
                this.namespace().id,
                this.entity().id,
                i.name,
                this.selectedStoreForIndex.name,
                i.method,
                newCols,
                indexOptions
            );

            this.addingIndex = true;
            this._crud.createIndex(index).subscribe({
                next: (res: RelationalResult) => {
                    if (!res.error) {

                        this.getGeneratedNames();
                        this.newIndexForm.reset({name: '', method: ''});
                        this.initNewIndexValues();
                        this.newIndexCols = new Map(Array.from(this.oldColumns().values()).map(c => [c.name, false]));
                        this.indexSubmitted = false;
                    } else {
                        this._toast.exception(res, 'Could not create index:');
                    }
                }, error: err => {
                    this._toast.exception(err.error, 'Could not create index:');
                    console.log(err);
                }
            }).add(() => this.addingIndex = false);
        }
    }

    getGeneratedNames() {
        this._crud.getGeneratedNames().subscribe({
            next: (names: RelationalResult) => {
                if (names != null && !names.error) {
                    this.proposedConstraintName = names.data[0][0];
                    this.proposedIndexName = names.data[0][2];
                }
            }, error: err => {
                console.log(err);
            }
        });
    }

    inputValidation(key) {
        if (this.newIndexForm.controls[key].value === '') {
            return '';
        } else if (this.newIndexForm.controls[key].valid) {
            return {'is-valid': true};
        } else {
            return {'is-invalid': true};
        }
    }

    onTypeChange() {
        this.updateColumn.controls['defaultValue'].setValue(null);
    }

    onTypeChange2(col: UiColumnDefinition) {
        if (col.defaultValue !== null) {
            this.assignDefault(col, false);
        }
        col.precision = null;
        col.scale = null;
    }

    validate(defaultValue) {
        if (defaultValue === null) {
            return '';
        } else if (isNaN(defaultValue) || defaultValue === '') {
            return 'is-invalid';
        } else {
            return 'is-valid';
        }
    }

    validatePartitionModification() {
        if (this.partitionsToModify) {
            for (const p of this.partitionsToModify) {
                if (p.selected) {
                    return true;
                }
            }
        }
        return false;
    }

    getOrNull(index: number) {
        return this.materializedInfo?.[index] || null;
    }

    getColumnsOfKey(constraint: ConstraintModel): Signal<string[]> {
        return computed(() => this._catalog.getKey(constraint.keyId).columnIds.map(id => this._catalog.getLogicalColumn(id).name));

    }

    getArray(values: IterableIterator<UiColumnDefinition>) {
        return Array.from(values);
    }

    openDataView() {
        this._router.navigate(['/views/data-table/' + this.currentRoute()]).then();
    }

    reloadSynchronizedMaterializedTable() {
        this.refreshSynchronizedMaterializedTable('button');
    }

    refreshSynchronizedMaterializedTable(refreshTrigger: string = 'selection', confirmedDataRefresh = false) {
        const entity = this.entity();
        const namespace = entity ? this._catalog.getNamespaceFromId(entity.namespaceId) : null;
        if (!entity?.synchronizedSourceEntityId || !namespace) {
            return;
        }

        this.loading.set(true);
        this.showSynchronizedRefreshPromptModal.set(false);
        this.showDataRefreshConfirmModal.set(false);
        this.showRefreshSummaryModal.set(false);
        this.refreshChangeDescriptions.set([]);
        this.refreshSummaryTrigger.set(null);
        const request = new RefreshRequest(entity.id, namespace.name, 1);
        request.refreshTrigger = refreshTrigger;
        request.confirmedDataRefresh = confirmedDataRefresh;
        this.pendingRefreshTrigger = refreshTrigger;
        if (!this._crud.refreshEntityData(this.webSocket, request)) {
            this.pendingRefreshTrigger = null;
            this.loading.set(false);
            this._toast.error('Could not establish a connection with the server.');
        }
    }

    closeSynchronizedRefreshPromptModal() {
        this.showSynchronizedRefreshPromptModal.set(false);
    }

    closeRefreshSummaryModal() {
        this.showRefreshSummaryModal.set(false);
    }

    hasAddableSynchronizedRefreshChanges() {
        return this.refreshChangeDescriptions()
            .some(change => !change.includes('requires synchronized materialization'));
    }

    hasSynchronizedRefreshChanges() {
        return this.refreshChangeDescriptions().length > 0;
    }

    applySynchronizedRefreshChanges(refreshData: boolean = false) {
        this.showSynchronizedRefreshPromptModal.set(false);
        this.refreshSynchronizedMaterializedTable(refreshData ? 'synchronizedApplyWithData' : 'synchronizedApply');
    }

    closeDeletedSourceMaterializationModal() {
        this.showDeletedSourceMaterializationModal.set(false);
        this.deletedSourceMaterializationMessage.set('');
    }

    deleteSynchronizedMaterialization() {
        const entity = this.entity();
        if (!entity) {
            return;
        }
        this.loading.set(true);
        this._crud.dropSynchronizedSourceMaterialization(new MaterializedRequest(entity.id)).subscribe({
            next: result => {
                if (result.error) {
                    this._toast.exception(result);
                    return;
                }
                this.closeDeletedSourceMaterializationModal();
                this._catalog.updateIfNecessary().subscribe();
                this._router.navigate(['/views/schema-editing/']).then();
                this._toast.success(`Deleted synchronized materialization "${entity.name}".`);
            },
            error: () => this._toast.error('Could not delete the synchronized materialization.')
        }).add(() => this.loading.set(false));
    }

    closeDataRefreshConfirmModal() {
        this.showDataRefreshConfirmModal.set(false);
        this.dataRefreshRowCount.set(null);
        this.pendingConfirmedRefreshTrigger = null;
    }

    confirmSynchronizedDataRefresh() {
        const refreshTrigger = this.pendingConfirmedRefreshTrigger;
        if (!refreshTrigger) {
            return;
        }
        this.showDataRefreshConfirmModal.set(false);
        this.dataRefreshRowCount.set(null);
        this.refreshSynchronizedMaterializedTable(refreshTrigger, true);
    }

    private handleSynchronizedRefreshFeedback(result: RelationalResult) {
        const refreshTrigger = this.pendingRefreshTrigger;
        this.pendingRefreshTrigger = null;

        if (!refreshTrigger || !this.entity()?.synchronizedSourceEntityId) {
            return;
        }

        const changeDescriptions = result.changeDescriptions ?? [];
        const schemaChangeDescriptions = this.schemaChangeDescriptions(changeDescriptions);
        if (result.sourceEntityDeleted) {
            this.refreshChangeDescriptions.set([]);
            this.showRefreshSummaryModal.set(false);
            this.showSynchronizedRefreshPromptModal.set(false);
            this.deletedSourceMaterializationMessage.set(changeDescriptions[0] ?? 'The source table was deleted in the source.');
            this.showDeletedSourceMaterializationModal.set(true);
            return;
        }
        if (result.dataRefreshRowCount !== undefined && result.dataRefreshRowCount !== null) {
            this.pendingConfirmedRefreshTrigger = refreshTrigger;
            this.dataRefreshRowCount.set(result.dataRefreshRowCount);
            this.showDataRefreshConfirmModal.set(true);
            this.loading.set(false);
            return;
        }

        if (refreshTrigger === 'synchronizedApply' || refreshTrigger === 'synchronizedApplyWithData') {
            if (schemaChangeDescriptions.length > 0) {
                this.refreshChangeDescriptions.set(schemaChangeDescriptions);
                this.refreshSummaryTrigger.set(refreshTrigger);
                this.showRefreshSummaryModal.set(true);
                this._catalog.updateIfNecessary().subscribe();
            } else {
                this.refreshChangeDescriptions.set([]);
                this.showRefreshSummaryModal.set(false);
                this._toast.info(refreshTrigger === 'synchronizedApplyWithData' ? 'Data refreshed.' : 'No applicable schema changes detected.');
            }
            return;
        }

        if (schemaChangeDescriptions.length > 0) {
            this.refreshChangeDescriptions.set(schemaChangeDescriptions);
            this.showSynchronizedRefreshPromptModal.set(true);
            return;
        }

        if (refreshTrigger === 'button') {
            this.refreshChangeDescriptions.set([]);
            this.showSynchronizedRefreshPromptModal.set(true);
        }
    }

    private schemaChangeDescriptions(changeDescriptions: string[]): string[] {
        return changeDescriptions.filter(change => change !== 'Refreshed data from source');
    }

    setTab(tab: Tabs) {
        this._router.navigate(['/views/schema-editing/', this.currentRoute(), tab]).then();
    }

    get selectedIndexMethodParams(): IndexParameterModel[] {
        if (!this.selectedStoreForIndex || !this.newIndexForm) {
            return [];
        }
        const methodName = this.newIndexForm.controls['method']?.value;
        const method = this.selectedStoreForIndex.indexMethods?.find(m => m.name === methodName);
        return method?.parameters || [];
    }

    validOptionsForParam(param: IndexParameterModel): string[] {
        if (param.name !== 'metric' || param.type !== 'ENUM' || !param.options) {
            return param.options || [];
        }
        const { isBit } = this.selectedVectorInfo;
        return isBit
            ? param.options.filter(o => o === 'HAMMING' || o === 'JACCARD')
            : param.options.filter(o => o !== 'HAMMING' && o !== 'JACCARD');
    }



    setupMethodChangeListener() {
        this.newIndexForm.controls['method'].valueChanges.subscribe(methodName =>
        {
            Object.keys(this.newIndexForm.controls).forEach(key => {
                if (key !== 'name' && key !== 'method') {
                    this.newIndexForm.removeControl(key);
                }
            });

            const params = this.selectedIndexMethodParams;
            for (const param of params) {
                this.newIndexForm.addControl(
                    param.name,
                    new UntypedFormControl(param.defaultValue || '')
                );
            }
        });
    }

    private isVectorColumn(col: UiColumnDefinition): boolean {
        return col.collectionsType === 'ARRAY'
            && col.dimension === 1
            && col.cardinality > 0
            && !col.elementsNullable;
    }

    private isBitVectorColumn(col: UiColumnDefinition): boolean {
        return this.isVectorColumn(col) && col.dataType?.toUpperCase() === 'BOOLEAN';
    }

    private get selectedVectorInfo(): { hasVector: boolean; isBit: boolean } {
        const selectedCols = Object.entries(this.newIndexCols)
            .filter(([_, checked]) => checked)
            .map(([name]) => this.oldColumns()?.get(name))
            .filter(col => !!col);
        const vectorCols = selectedCols.filter(col => this.isVectorColumn(col));
        return {
            hasVector: vectorCols.length > 0,
            isBit: vectorCols.length > 0 && vectorCols.every(col => this.isBitVectorColumn(col))
        };
    }

    get availableIndexMethods(): IndexMethodModel[] {
        if (!this.selectedStoreForIndex?.indexMethods) {
            return [];
        }
        const { hasVector } = this.selectedVectorInfo;
        if (hasVector) {
            const vectorMethods = this.selectedStoreForIndex.indexMethods.filter(m => m.category === 'VECTOR');
            if (vectorMethods.length > 0) {
                return vectorMethods;
            }
            // store doesn't support vector indexes - fall back to regular methods
            return this.selectedStoreForIndex.indexMethods.filter(m => m.category !== 'VECTOR');
        }
        return this.selectedStoreForIndex.indexMethods.filter(m => m.category !== 'VECTOR');
    }

    onIndexColumnChange(columnName: string, checked: boolean) {
        if (checked) {
            const col = this.oldColumns()?.get(columnName);
            if (col && this.isVectorColumn(col)) {
                // vector column checked: enforce single-column selection
                Object.keys(this.newIndexCols).forEach(key => {
                    if (key !== columnName) {
                        this.newIndexCols[key] = false;
                    }
                });
            } else {
                // non-vector column checked: uncheck any vector columns
                Array.from(this.oldColumns()?.entries() ?? [])
                    .filter(([_, c]) => this.isVectorColumn(c))
                    .forEach(([name]) => { this.newIndexCols[name] = false; });
            }
        }
        const firstMethod = this.availableIndexMethods[0];
        if (firstMethod) {
            this.newIndexForm.controls['method'].setValue(firstMethod.name);
        }
    }
}
