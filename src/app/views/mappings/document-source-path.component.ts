import {CommonModule} from '@angular/common';
import {OverlayModule} from '@angular/cdk/overlay';
import {Component, ElementRef, Input, OnChanges, OnDestroy, ViewChild} from '@angular/core';
import {FormControl, ReactiveFormsModule} from '@angular/forms';
import {TooltipModule} from 'ngx-bootstrap/tooltip';
import {ITreeOptions, TreeComponent, TreeModel, TreeModule, TreeNode} from '@ali-hm/angular-tree-component';
import {DocumentSchemaField} from './mapping.model';
import {formatDocumentPath, parseDocumentPath} from './document-mapping-rules';

interface PathNode {
    path: string[];
    key: string;
    label: string;
    types: string[];
    children: PathNode[];
    id: string;
}

let nextPicker = 0;

@Component({
    selector: 'app-document-source-path',
    standalone: true,
    imports: [CommonModule, ReactiveFormsModule, OverlayModule, TreeModule, TooltipModule],
    templateUrl: './document-source-path.component.html',
    styleUrls: ['./document-source-path.component.scss']
})
export class DocumentSourcePathComponent implements OnChanges, OnDestroy {
    @Input() control: FormControl<string>;
    @Input() fields: DocumentSchemaField[] = [];
    @Input() disabled = false;
    @Input() invalid = false;
    @Input() errorMessage: string | null = null;
    @Input() label: string;
    @ViewChild('input') input: ElementRef<HTMLInputElement>;
    @ViewChild(TreeComponent) set tree(component: TreeComponent | undefined) {
        this.treeModel = component?.treeModel;
        if (this.treeModel) {
            this.refreshTree();
            if (this.pendingKey) {
                Promise.resolve().then(() => {
                    if (this.opened && this.treeModel === component.treeModel && this.pendingKey) {
                        this.navigate(this.pendingKey);
                        this.pendingKey = null;
                    }
                });
            }
        }
    }
    readonly id = `document-path-${nextPicker++}`;
    readonly treeOptions: ITreeOptions = {displayField: 'label', allowDrag: false, allowDrop: false, scrollOnActivate: false};
    opened = false;
    filter = '';
    roots: PathNode[] = [];
    private treeModel?: TreeModel;
    private searchPaths: string[] = [];
    private expandedNodeIds: Record<string, boolean> = {};
    private pendingKey: string | null = null;
    private previousFields: DocumentSchemaField[];

    ngOnChanges() {
        if (this.previousFields !== this.fields) {
            this.treeModel?.setFocusedNode(null);
            this.previousFields = this.fields;
            const nodes = new Map<string, PathNode>();
            this.roots = [];
            for (const field of this.fields) {
                let siblings = this.roots;
                for (let depth = 1; depth <= field.path.length; depth++) {
                    const path = field.path.slice(0, depth);
                    const key = JSON.stringify(path);
                    let node = nodes.get(key);
                    if (!node) {
                        node = {path, key, label: path[depth - 1] === '*' ? '[]' : path[depth - 1], types: [], children: [], id: `${this.id}-${nodes.size}`};
                        nodes.set(key, node);
                        siblings.push(node);
                    }
                    if (depth === field.path.length) {
                        node.types = field.types.filter(type => type !== 'NULL');
                    }
                    siblings = node.children;
                }
            }
            const sort = (nodes: PathNode[]) => {
                nodes.sort((left, right) => left.label.localeCompare(right.label));
                nodes.forEach(node => sort(node.children));
            };
            sort(this.roots);
            this.searchPaths = Array.from(nodes.values(), node => formatDocumentPath(node.path).toLocaleLowerCase());
            this.expandedNodeIds = {};
        }
        if (this.disabled || !this.fields.length) {
            this.close();
        }
    }

    open() {
        if (!this.disabled && this.fields.length) {
            this.opened = true;
            this.filter = '';
            this.refreshTree();
        }
    }

    close() {
        this.opened = false;
        this.pendingKey = null;
        if (this.treeModel?.isFocused) {
            this.treeModel.setFocus(false);
        }
    }

    ngOnDestroy() {
        this.close();
    }

    get activeNodeId(): string | null {
        return this.treeModel?.getFocusedNode()?.id ?? null;
    }

    get noMatches(): boolean {
        return !!this.filter && !this.searchPaths.some(path => path.includes(this.filter));
    }

    get popupWidth(): number {
        return Math.min(360, window.innerWidth - 16);
    }

    selected(node: PathNode): boolean {
        return JSON.stringify(parseDocumentPath(this.control.value)) === node.key;
    }

    typed(value: string) {
        if (!this.disabled && this.fields.length) {
            this.opened = true;
            this.filter = value.toLocaleLowerCase();
            this.refreshTree();
        }
    }

    rememberExpansion(event: {node: TreeNode; isExpanded: boolean}) {
        if (!this.filter) {
            this.expandedNodeIds[event.node.id] = event.isExpanded;
        }
    }

    selectable(node: PathNode): boolean {
        return !!parseDocumentPath(formatDocumentPath(node.path));
    }

    pathLabel(node: PathNode): string {
        return formatDocumentPath(node.path);
    }

    select(node: PathNode) {
        if (!this.disabled && this.selectable(node)) {
            this.control.setValue(formatDocumentPath(node.path));
            this.control.markAsDirty();
            this.control.markAsTouched();
            this.close();
            this.input.nativeElement.focus();
        }
    }

    outside(event: MouseEvent) {
        if (!this.input.nativeElement.parentElement.contains(event.target as Node)) {
            this.close();
        }
    }

    keydown(event: KeyboardEvent) {
        if (this.disabled || !this.fields.length) {
            return;
        }
        if (event.key === 'Escape' || event.key === 'Tab') {
            if (this.opened && event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
            }
            this.close();
            if (event.key === 'Escape') {
                this.input.nativeElement.focus();
            }
            return;
        }
        if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Enter'].includes(event.key) || !this.opened && event.key !== 'ArrowDown') {
            return;
        }
        if (['ArrowRight', 'ArrowLeft'].includes(event.key) && !this.activeNodeId) {
            return;
        }
        if (event.key === 'Enter' && event.target !== this.input.nativeElement) {
            event.stopPropagation();
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (!this.opened) {
            this.open();
        }
        if (this.treeModel) {
            this.navigate(event.key);
        } else {
            this.pendingKey = event.key;
        }
    }

    refreshTree() {
        const tree = this.treeModel;
        if (!tree) {
            return;
        }
        tree.setFocusedNode(null);
        if (this.filter) {
            tree.filterNodes(node => formatDocumentPath(node.data.path).toLocaleLowerCase().includes(this.filter));
        } else {
            tree.clearFilter();
            tree.expandedNodeIds = {...this.expandedNodeIds};
        }
    }

    private navigate(key: string) {
        const tree = this.treeModel;
        switch (key) {
            case 'ArrowDown': tree.focusNextNode(); break;
            case 'ArrowUp':
                if (tree.getFocusedNode()) {
                    tree.focusPreviousNode();
                } else {
                    tree.getFirstRoot(true)?.focus();
                }
                break;
            case 'ArrowRight': tree.focusDrillDown(); break;
            case 'ArrowLeft': tree.focusDrillUp(); break;
            case 'Enter':
                if (tree.getFocusedNode()) {
                    this.select(tree.getFocusedNode().data);
                } else {
                    this.close();
                }
                break;
        }
    }
}
