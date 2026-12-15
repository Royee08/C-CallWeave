/* global acquireVsCodeApi, d3, dagre */
(() => {
    'use strict';
    const api = acquireVsCodeApi();
    const el = id => document.getElementById(id);
    const canvas = d3.select('#canvas');
    const graph = d3.select('#graph');
    const picker = el('picker');
    let root, queryId = 0, nextId = 0, vertical = false, bottomUp = false, outgoing = false;
    const relations = new Map();
    // Scope filters to an actual parent occurrence, never to a function name.
    const focusStack = [];
    const pending = new Set();
    const membership = new Map(); // Exact occurrence -> explicitly chosen group, never by name.
    let displayed = [];
    let autoFit = true, bounds, size, transform = d3.zoomIdentity;
    const zoom = d3.zoom().scaleExtent([0.01, 8]).clickDistance(4)
        .on('start', () => { picker.hidden = true; })
        .on('zoom', event => {
            if (event.sourceEvent) autoFit = false;
            transform = event.transform;
            graph.attr('transform', transform);
        });
    canvas.call(zoom).on('dblclick.zoom', null);

    function center(scale) {
        if (!size || !bounds) return;
        const freeX = size.w - bounds.width * scale, freeY = size.h - bounds.height * scale;
        // Keep the original leading margin when there is space, instead of shifting
        // the whole tree whenever a new level is opened.
        const x = (vertical ? freeX / 2 : Math.min(90, freeX / 2)) - bounds.x * scale;
        const margin = Math.min(60, freeY / 2);
        const y = (!vertical ? freeY / 2 : bottomUp ? freeY - margin : margin) - bounds.y * scale;
        canvas.call(zoom.transform, d3.zoomIdentity.translate(x, y).scale(scale));
    }
    function fit() {
        autoFit = true;
        if (!size || !bounds) return;
        const k = Math.min(1, Math.max(size.w * 0.8, size.w - 48) / bounds.width,
            Math.max(size.h * 0.8, size.h - 48) / bounds.height);
        zoom.scaleExtent([Math.min(0.01, k), 8]);
        center(k);
    }
    function scaleBy(factor) {
        autoFit = false;
        canvas.call(zoom.scaleBy, factor);
    }
    function resize() {
        const w = el('view').clientWidth, h = el('view').clientHeight;
        if (!w || !h) return;
        const old = size;
        size = {w, h};
        if (autoFit) fit();
        else if (old) canvas.call(zoom.translateBy, (w - old.w) / (2 * transform.k), (h - old.h) / (2 * transform.k));
    }
    new ResizeObserver(resize).observe(el('view'));

    // Occurrences survive redraws, direction changes, and collapsing a parent.
    // A query response may populate the shared call-site cache, but never opens a branch itself.
    function occurrence(name, parent, site) {
        const definitionFile = site.definitionFile || null;
        const key = JSON.stringify([name, definitionFile || site.filePath || null]);
        let cycle = false;
        for (let p = parent; p; p = p.parent) {
            if (p.key === key || (p.name === name && (!definitionFile || !p.definitionFile))) {
                cycle = true; break;
            }
        }
        return {id:'n' + nextId++, name, key, definitionFile, parent, site:parent ? site : null,
            cycle, open:!parent, children:[]};
    }
    const members = item => item.members || [item];
    const sources = item => item.sources || [item];
    function toggle(node) {
        const item = node.item;
        if (node.leaf) return;
        item.open = !item.open;
        if (item.open && !relations.has(item.key) && !pending.has(item.key)) {
            pending.add(item.key);
            api.postMessage({command:'fetchChildNodes', nodeName:item.name, queryId,
                mode:outgoing ? 'callees' : 'callers', definitionFile:item.definitionFile, requestKey:item.key});
        }
        draw(item.id);
    }
    function restore(rule) {
        if (rule) focusStack.splice(focusStack.indexOf(rule), 1);
        else focusStack.length = 0;
        autoFit = true;
        draw();
    }
    function focusBranch(node) {
        if (node.focusRule) return restore(node.focusRule);
        // Keep all incoming paths of a shared node. Hide only their siblings;
        // original occurrences, expansion flags and merge history stay intact.
        const parents = new Set(node.parents.filter(p => p.children.length > 1).flatMap(p => sources(p.item)));
        if (!parents.size) return;
        focusStack.push({parents, keep:new Set(members(node.item))});
        autoFit = true;
        draw();
    }
    function merge(a, b) {
        if (a.key !== b.key || a === b) return;
        const pair = [a,b];
        // Preserve independently expanded subtrees. If neither side was open,
        // expanding the shared node later should request its neighbors just once.
        const open = pair.filter(item => item.open);
        const group = {
            id: 'g' + nextId++, key: a.key, name: a.name, definitionFile:a.definitionFile, pair,
            members: pair.flatMap(members), open: !!open.length,
            sources: open.length ? open.flatMap(sources) : sources(a)
        };
        for (const item of group.members) membership.set(item, group);
        draw(a.id, group.id);
    }
    function split(group) {
        // One undo per guide: older merges on both sides remain intact.
        for (const part of group.pair) {
            for (const item of members(part)) {
                if (part.pair) membership.set(item, part);
                else membership.delete(item);
            }
        }
        draw(group.id, group.pair[0].id);
    }
    function buildGraph() {
        const nodes = [], edges = [], seen = new Map();
        let truncated = false;
        function visit(branch) {
            const item = membership.get(branch) || branch;
            let node = seen.get(item);
            if (!node) {
                node = {id: item.id, name: item.name, key: item.key, item, sites: [], parents: [], children: []};
                nodes.push(node);
                seen.set(item, node);
            }
            if (branch.site) node.sites.push(branch.site);
            return node;
        }
        visit(root);
        for (const node of nodes) {
            const calls = relations.get(node.key);
            node.leaf = node.item.cycle || calls?.length === 0;
            if (!node.item.open || node.leaf || !calls) continue;
            const linked = new Set();
            for (const source of sources(node.item)) {
                const rule = focusStack.findLast(f => f.parents.has(source));
                for (const [index, call] of calls.entries()) {
                    if (rule && !rule.keep.has(source.children[index])) continue;
                    if (nodes.length >= 1500) { truncated = true; break; }
                    const branch = source.children[index] ??= occurrence(call.name, source, {...call, related: node.name});
                    const child = visit(branch);
                    if (rule) child.focusRule = rule;
                    if (linked.has(child)) continue;
                    linked.add(child);
                    child.parents.push(node);
                    node.children.push(child);
                    edges.push({from: node, to: child});
                }
            }
        }
        return {nodes, edges, truncated};
    }

    function menu(event, title, choices) {
        event.preventDefault();
        picker.replaceChildren();
        if (title) {
            const header = document.createElement('strong');
            header.textContent = title;
            picker.append(header);
        }
        for (const [text, action] of choices) {
            const option = document.createElement('button');
            option.textContent = text;
            option.onclick = () => { picker.hidden = true; action(); };
            picker.append(option);
        }
        picker.hidden = false;
        picker.style.left = Math.max(0, Math.min(event.clientX, innerWidth - picker.offsetWidth - 6)) + 'px';
        picker.style.top = Math.max(0, Math.min(event.clientY, innerHeight - picker.offsetHeight - 6)) + 'px';
        picker.querySelector('button').focus();
    }
    function location(site) {
        const path = outgoing ? `${site.related} → ${site.name}` : `${site.name} → ${site.related}`;
        return `${path}  ·  ${site.filePath}:${site.lineNumber}`;
    }
    function jump({filePath, lineNumber}) {
        api.postMessage({command: 'sendFunctionCallerInfo', functionCallerInfo: {filePath, lineNumber}});
    }
    function showSites(event, node) {
        event.preventDefault();
        event.stopPropagation();
        const choices = [];
        if (node.focusRule || node.parents.some(p => p.children.length > 1)) {
            choices.push([node.focusRule ? '恢复同级分支　Alt+单击' : '只看此分支　Alt+单击', () => focusBranch(node)]);
        }
        if (focusStack.length && !node.sites.length) choices.push(['恢复全部分支', () => restore()]);
        if (!choices.length && node.sites.length === 1) return jump(node.sites[0]);
        for (const site of node.sites) choices.push([`跳转到 ${location(site)}`, () => jump(site)]);
        if (choices.length) menu(event, node.name, choices);
    }

    // The ordinary view is the original d3 tree: ranks are depth from the query,
    // NOT distance from the deepest leaf. All nodes at a depth share a leading edge.
    function layoutTree(nodes, hasPairs) {
        const tree = d3.hierarchy(nodes[0]);
        const gap = hasPairs ? 36 : 20;
        d3.tree().nodeSize([1, 1]).separation((a, b) => {
            const width = vertical ? (a.data.w + b.data.w) / 2 : 30;
            return (width + gap) * (a.parent === b.parent ? 1 : 1.5);
        })(tree);
        const widths = [], left = [0];
        for (const {depth, data} of tree) widths[depth] = Math.max(widths[depth] || 0, data.w);
        for (const {x, depth, data} of tree) {
            left[depth + 1] = left[depth] + widths[depth] + 50;
            data.x = vertical ? x : left[depth] + data.w / 2;
            data.y = vertical ? depth * (bottomUp ? -80 : 80) : x;
            data.lane = vertical ? data.y + (bottomUp ? -40 : 40) : left[depth] + widths[depth] + 25;
        }
    }
    function layoutShared(nodes, edges) {
        // Dagre's longest-path ranker anchors SINKS. Reverse both edges and the
        // layout direction so the query is the sink and short branches stay near it.
        const layout = new dagre.graphlib.Graph().setGraph({
            rankdir: vertical ? 'BT' : 'RL', nodesep: 36,
            ranksep: 50, ranker: 'longest-path'
        });
        // Reserve equal slots for parallel branches of a join before layout.
        // Vertical labels keep their natural width; horizontal edges also
        // need matching start positions so the two sides mirror each other.
        for (const n of nodes) n.slot = n.w;
        for (const n of nodes) {
            if (n.parents.length < 2) continue;
            const width = Math.max(...n.parents.map(p => p.w));
            for (const p of n.parents) p.slot = Math.max(p.slot, width);
        }
        for (const n of nodes) {
            if (!vertical) n.w = n.slot;
            layout.setNode(n.id, {width: n.slot, height: 30});
        }
        for (const e of edges) layout.setEdge(e.to.id, e.from.id, {});
        dagre.layout(layout);
        const ranks = new Map();
        for (const n of nodes) {
            const {x, y, rank} = layout.node(n.id);
            Object.assign(n, {x, y, rank});
            if (!ranks.has(rank)) ranks.set(rank, []);
            ranks.get(rank).push(n);
        }
        for (const e of edges) e.route = layout.edge(e.to.id, e.from.id).points.slice().reverse();
        for (const row of ranks.values()) {
            const maxWidth = Math.max(...row.map(n => n.w));
            const left = row[0].x - maxWidth / 2;
            for (const n of row) {
                if (!vertical) n.x = left + n.w / 2;
                n.lane = vertical ? n.y + 40 : left + maxWidth + 25;
            }
        }
        // Center a fan-in/fan-out on the outermost branch axes, respecting
        // surrounding boxes. Leave Dagre's intermediate bypass lanes intact.
        if (edges.every(e => e.route.length <= 3)) {
            const cross = vertical ? 'x' : 'y';
            const half = n => vertical ? n.w / 2 : 15;
            for (const row of ranks.values()) row.sort((a,b) => a[cross] - b[cross]);
            for (const row of ranks.values()) row.forEach((n,i) => {
                const fan = n.parents.length > 1 ? n.parents : n.children;
                if (fan.length < 2) return;
                const coords = fan.map(p => p[cross]);
                const middle = (Math.min(...coords) + Math.max(...coords)) / 2;
                const prev = row[i-1], next = row[i+1];
                const low = prev ? prev[cross] + half(prev) + half(n) + 36 : -Infinity;
                const high = next ? next[cross] - half(next) - half(n) - 36 : Infinity;
                n[cross] = Math.max(low, Math.min(high, middle));
            });
        }
        if (bottomUp) {
            for (const n of nodes) { n.y = -n.y; n.lane = -n.lane; }
            for (const e of edges) for (const p of e.route) p.y = -p.y;
        }
    }
    function connector({from:a, to:b, route}) {
        const along = p => vertical ? p.y : p.x;
        const across = p => vertical ? p.x : p.y;
        const point = (u,v) => vertical ? `${v},${u}` : `${u},${v}`;
        const sign = bottomUp ? -1 : 1;
        if (route && sign * (along(b) - along(a)) <= 0) return route.map(p => `${p.x},${p.y}`).join(' ');
        const start = along(a) + sign * (vertical ? 15 : a.w / 2);
        const end = along(b) - sign * (vertical ? 15 : b.w / 2);
        let side = across(a);
        const points = [point(start, side)];
        let bend = a.lane;
        if (route?.length > 3) {
            for (let i = 1; i < route.length - 2; i += 2) {
                bend = along(route[i]);
                points.push(point(bend, side));
                side = across(route[i+1]);
                points.push(point(bend, side));
            }
            bend = along(route[route.length-2]);
        }
        points.push(point(bend, side), point(bend, across(b)), point(end, across(b)));
        return points.join(' ');
    }

    // Dashed guides are separate from the solid call edges. The transparent stroke
    // also catches clicks in the gaps, without covering the node faces above it.
    function renderActions(nodes, duplicates) {
        const controls = [];
        const connected = new Map();
        const occupied = nodes.map(n => ({x:n.x, y:n.y, w:n.w / 2, h:15}));
        const free = p => !occupied.some(r => Math.abs(p.x-r.x) < r.w+9 && Math.abs(p.y-r.y) < r.h+9);
        const point = p => `${p.x},${p.y}`;
        function add(control, start, bend, end = bend) {
            occupied.push({...bend, w:7, h:7});
            const path = `M${point(start)}L${point(bend)}` + (end === bend ? '' : `L${point(end)}`);
            controls.push({...control, path});
        }
        function boundary(n, toward) {
            const dx = toward.x - n.x, dy = toward.y - n.y;
            const t = 1 / Math.max(Math.abs(dx) / (n.w / 2), Math.abs(dy) / 15);
            return {x:n.x + t * dx, y:n.y + t * dy};
        }
        for (const list of duplicates) {
            list.sort((a,b) => vertical ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x);
            for (let i = 1; i < list.length; i++) {
                const a = list[i-1], b = list[i];
                const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
                let bend = {x,y};
                // When a third node sits in the middle, bend the guide around it.
                for (let j = 1; !free(bend); j++) {
                    const d = Math.ceil(j / 2) * (j % 2 ? 18 : -18);
                    bend = vertical ? {x, y:y+d} : {x:x+d, y};
                }
                for (const n of [a,b]) {
                    if (!connected.has(n)) connected.set(n, []);
                    connected.get(n).push(bend);
                }
                add({targets:[a,b], label:`合并这两个 ${a.name}`, run:() => merge(a.item,b.item)},
                    boundary(a,bend), bend, boundary(b,bend));
            }
        }
        // Keep the undo handle perpendicular to the direction of expansion. Prefer
        // the free side, then a corner if the node has a neighbour on both sides.
        for (const n of nodes) {
            if (!n.item.pair || n.sites.length < 2) continue;
            const offset = vertical ? n.w/2 + 16 : 31;
            const side = vertical ? 1 : -1;
            const at = (sign, shift) => vertical
                ? {x:n.x + sign*offset, y:n.y + shift}
                : {x:n.x + shift, y:n.y + sign*offset};
            // Never let the short undo stroke sit on top of a join stroke.
            const clear = p => free(p) && !(connected.get(n) || []).some(q => {
                const dx = p.x-n.x, dy = p.y-n.y, ax = q.x-n.x, ay = q.y-n.y;
                return dx*ax + dy*ay > 0 && Math.abs(dx*ay - dy*ax) < 16*Math.hypot(ax,ay);
            });
            let bend = at(side, 0);
            for (let j = 1; !clear(bend); j++) {
                const step = Math.floor(j / 2);
                const shift = Math.ceil(step / 2) * (step % 2 ? 18 : -18);
                bend = at(j % 2 ? -side : side, shift);
            }
            add({targets:[n], split:true, label:`拆分 ${n.name}，恢复上次合并前的分支`, run:() => split(n.item)},
                boundary(n,bend), bend);
        }
        function mark(control) {
            graph.selectAll('.node').classed('target', n => !!control?.targets.includes(n));
        }
        const actions = d3.select('#actions').selectAll('g.action').data(controls, c => c.targets.map(n => n.id).join(':'))
            .join(enter => {
                const g = enter.append('g').attr('role','button').attr('tabindex',0)
                    .on('click', (e,c) => { e.stopPropagation(); c.run(); })
                    .on('keydown', (e,c) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c.run(); } })
                    .on('mouseenter focus', (_,c) => mark(c)).on('mouseleave blur', () => mark(null));
                g.append('title');
                g.append('path').attr('class','guide-hit');
                g.append('path').attr('class','guide');
                return g;
            });
        actions.attr('class', c => c.split ? 'action split' : 'action merge').attr('aria-label', c => c.label);
        actions.select('title').text(c => c.label);
        actions.select('.guide-hit').attr('d', c => c.path);
        actions.select('.guide').attr('d', c => c.path);
    }

    function draw(anchorId, replacement = anchorId) {
        if (!root) return;
        picker.hidden = true;
        const anchor = displayed.find(n => n.id === anchorId);
        const {nodes, edges, truncated} = buildGraph();
        const groups = d3.select('#nodes').selectAll('g.node').data(nodes, n => n.id).join(enter => {
            const g = enter.append('g').attr('role', 'button').attr('tabindex', 0)
                .on('click', (e, n) => e.altKey ? focusBranch(n) : toggle(n)).on('contextmenu', showSites)
                .on('keydown', (e, n) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(n); }
                });
            g.append('title');
            g.append('rect').attr('height', 30).attr('y', -15);
            g.append('text').attr('class', 'label').attr('text-anchor', 'middle').attr('dy', '.35em');
            const plus = g.append('g').attr('class', 'expand-symbol');
            plus.append('circle').attr('r', 6);
            plus.append('path').attr('d', 'M-3,0H3M0,-3V3');
            return g;
        });
        groups.attr('class', n => 'node' + (n === nodes[0] ? ' root' : '') + (n.leaf ? ' leaf' : '') + (n.focusRule ? ' focused' : ''))
            .attr('aria-label', n => n.name).attr('aria-expanded', n => n.leaf ? null : n.item.open);
        groups.select('title').text(n => [n.item.cycle ? '递归调用' : n.leaf ? (outgoing ? '没有下游调用' : '没有上游调用者') : n.name,
            ...(n.focusRule ? ['Alt+单击恢复同级分支'] : n.parents.some(p => p.children.length > 1) ? ['Alt+单击只看此分支'] : []),
            ...n.sites.map(location)].join('\n'));
        groups.select('.label').text(n => n.name).each(function(n) {
            n.w = Math.ceil(this.getComputedTextLength()) + 20;
        });
        const duplicates = [...d3.group(nodes.filter(n => !n.item.cycle), n => n.key).values()].filter(a => a.length > 1);
        if (nodes.some(n => n.item.pair)) layoutShared(nodes, edges);
        else layoutTree(nodes, !!duplicates.length);
        groups.attr('transform', n => `translate(${n.x},${n.y})`);
        groups.select('rect').attr('x', n => -n.w / 2).attr('width', n => n.w);
        groups.select('.expand-symbol')
            .attr('display', n => !n.item.open && !n.leaf && sources(n.item).some(s => s.children.length > 0) ? null : 'none')
            .attr('transform', n => vertical ? `translate(0,${bottomUp ? -21 : 21})` : `translate(${n.w / 2 + 6},0)`);
        d3.select('#edges').selectAll('polyline').data(edges).join('polyline').attr('class', 'link')
            .attr('marker-start', outgoing ? null : 'url(#arrow)')
            .attr('marker-end', outgoing ? 'url(#out-arrow)' : null).attr('points', connector);
        renderActions(nodes, duplicates);
        el('limit').hidden = !truncated;
        displayed = nodes;
        const box = graph.node().getBBox();
        if (box.width && box.height) bounds = box;
        if (autoFit) fit();
        else if (anchor) {
            const moved = nodes.find(n => n.id === replacement);
            if (moved) canvas.call(zoom.translateBy, anchor.x - moved.x, anchor.y - moved.y);
        }
    }

    function init(message) {
        queryId++;
        relations.clear(); pending.clear(); membership.clear(); focusStack.length = 0;
        displayed = [];
        nextId = 0;
        const {name, mode, sites, definitionFile} = message.treeData;
        outgoing = mode === 'callees';
        root = occurrence(name, null, {definitionFile});
        relations.set(root.key, sites);
        el('placeholder').hidden = true;
        bounds = null;
        autoFit = true;
        bottomUp = message.direction === 'bottomUp';
        vertical = bottomUp || message.direction === 'vertical';
        resize();
        draw();
    }
    window.addEventListener('message', ({data: msg}) => {
        if (msg.command === 'receiveTreeData') init(msg);
        if (msg.command === 'receiveChildNodes' && msg.queryId === queryId) {
            if (!pending.delete(msg.requestKey)) return;
            relations.set(msg.requestKey, msg.childNodes.sites);
            draw(displayed.find(n => n.key === msg.requestKey && n.item.open)?.id);
        }
        if (msg.command === 'updatePosition') {
            el('placeholder').hidden = !!root || msg.host !== 'view';
            el('placeholder').dataset.mode = msg.position === 'bottom' ? 'bottom' : 'tab';
        }
    });
    el('use-panel-button').onclick = () => api.postMessage({command: 'useBottomPosition'});
    function orient(isVertical, up = false) {
        vertical = isVertical;
        bottomUp = isVertical && up;
        autoFit = true;
        draw();
    }
    const commands = {
        v: () => orient(!vertical), b: () => orient(true, !bottomUp),
        f: fit, '+': () => scaleBy(1.25), '-': () => scaleBy(0.8),
        '0': () => { autoFit = false; center(1); }
    };
    canvas.on('contextmenu', event => {
        if (!root) return;
        menu(event, null, [
            [vertical ? '横向展开　V' : '从上往下　V', commands.v],
            [bottomUp ? '从上往下　B' : '从下往上　B', commands.b],
            ...(focusStack.length ? [['撤销上一次聚焦　Esc', () => restore(focusStack.at(-1))],
                ['恢复全部分支', () => restore()]] : []),
            ['放大　+', commands['+']], ['缩小　−', commands['-']],
            ['恢复 100%　0', commands['0']], ['适应窗口　F', fit]
        ]);
    });
    document.addEventListener('pointerdown', e => { if (!picker.contains(e.target)) picker.hidden = true; });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            if (!picker.hidden) picker.hidden = true;
            else if (focusStack.length) restore(focusStack.at(-1));
            return;
        }
        if (!root || e.ctrlKey || e.altKey || e.metaKey || !picker.hidden) return;
        const action = commands[e.key === '=' ? '+' : e.key.toLowerCase()];
        if (action) { e.preventDefault(); action(); }
    });
    api.postMessage({command: 'requestPosition'});
})();
