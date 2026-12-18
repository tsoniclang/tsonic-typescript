# TypeScript Target Architecture

## Boundary

### Layout-Backed Pointers

Explicit location relationships consume `selectTsonicPointerView`,
`selectTsonicMemoryFieldBinding`, and `selectTsonicMemoryRecordBinding` on their
exact checked calls. A pointer view lowers to the runtime's read-free
`viewLocation`: it retains its base without accessing the base value.
Existing `projectLocation` continues to load/store through its source converter.
Missing or contradictory facts reject, including same-name imports without
the canonical provider selection.

A field binding captures its pointer once in a closed, typed field carrier.
Record binding evaluates all those operands in authored order, then constructs
statically named accessors and explicit property-location identities. No field
is read during construction. Ordinary accessors never acquire this identity
rule. Binding-only field/layout operands erase after the shared metadata-use
check and do not request byte codecs; only an independently selected raw
operation may demand a codec. The generated runtime constructor uses a finite
source-selected factory, not reflection or dynamic property installation.

Raw-memory and layout semantics come from the public finalized source-core
facts, not from marker names or Go source. The target exact-joins each fact to
its call, type, selected field, and registered source ABI before printing.
The retired object-only raw binding is rejected, never adapted.

Raw/typed location selection uses the shared finalized selector, including
the complete selected child-layout graph. Layout observations likewise use
the shared validated observation query; a descriptor embedded in another fact
does not substitute for its own finalized child/ABI evidence. Address/integer
facts carry an exact unsigned 32/number or 64/bigint domain matching their
selected ABI. This target validates that evidence before rejecting physical
address execution; it never coerces a 64-bit address through number.

Layout facts are a closed `value | array` graph. A value owns its declared
fields; an array owns one selected element layout and an exact bigint extent
with its authored number/bigint runtime base. Child stride is not whole-array
stride. The target never infers element layout from a JavaScript numeric
carrier, fabricates fields for indexes, or converts a large count to number.

One program-level demand pass follows finalized raw-location selections to
their layout children. Only those descriptors request executable codecs.
Compile-time-only descriptors and field builders erase after their exact
metadata-use check; layout observations consume the shared validated query.
Consequently `sizeOf(memoryArrayLayout(abi, 0, 1, 0, empty, 9007199254740993n))`
can emit `0` without allocating an array or building a memory codec. Type-only
imports whose exact uses all disappear with metadata may disappear with them;
ordinary public-signature uses remain. Runtime escapes of descriptors reject.

An ordinary selected `FixedArray<Element, Extent>` type lowers to the target
runtime's type-only structural carrier. This retains indexed mutation,
iteration, readonly length and the exact extent without introducing a wrapper
or changing backing identity. Only finalized facts on the exact authored type
and the exact provider binding authorize that replacement. Same-spelled local
types stay ordinary. Metadata-only references still erase with their owning
descriptor; ordinary storage references do not. This planning runs even for a
file containing only the array type and no raw-memory call or import. Paired
type-name/type-reference facts must agree on the exact element and extent.
Ordinary authored aliases stay aliases; the target does not recognize marker
spelling through an alias's resolved shape. The extent annotation is emitted
from the finalized exact number/bigint fact.

This type-only lowering adds no copying, wrapping or memory allocation. A
selected fixed-array `defaultValue` allocation currently rejects explicitly;
it is not expanded into a huge JavaScript array or an interpreter for native
zero-sized memory. Metadata-only size/alignment observations remain supported.

A raw operation whose physical graph includes an inline array selects an exact
array-address descriptor, not an executable array byte codec. The descriptor
retains the finalized count, child shape, ABI dimensions and whole-array stride.
Address formation, nil, identity/hash and checked view formation use the existing
location runtime without reading or enumerating elements. Empty and huge
zero-sized extents allocate no backing. Byte access rejects before array-sized
scratch allocation or source mutation, including when another scalar layout attempts to
read array-owned storage. A typed view must still fit its actual retained
allocation; array metadata does not prove a containing allocation from a lone
element address. Metadata-only arrays still erase. This neither selects a
scalar/zero-sized-record codec for an array nor introduces a general JavaScript
byte-memory emulator to accommodate native-target preservation.

The JavaScript target retains its established workload correctness and
performance characteristics independently of native preservation. Native
consumers receive canonical GoToTS output directly. Richer canonical types do
not authorize new runtime machinery or a provider/string representation rewrite
in this target; any necessary execution change needs a concrete reached
workload and exact evidence.

`toRawPointer(addressOf(count), layout)` retains writable storage. A matching
`reinterpretRawPointer(raw, layout)` produces a view whose writes update that
same storage. Byte offsets preserve exact integer values, byte order, bounds,
and alignment. The one TypeScript runtime owns these locations and their
equality/hash identity; the emitter does not create another pointer runtime.

Closed direct-object and mutable-cell pointer hashes call that runtime's
`hashObjectIdentity` directly, including nil. They do not fabricate raw
addresses, allocate hash wrappers or introduce nullable hashing closures.
Forwarding projection collapse preserves the exact checked call's explicit
type arguments as a TS-Go instantiation expression. A generic converter whose
instantiation is implicit retains its checked arrow; the target does not infer
replacement type arguments from physical storage.

Projected-property fusion requires the exact selected keyed-storage type to
equal the projection's source pointee. A read-flow type is not that contract:
`T[][number]` is `T`, even when an indexed read is `T | undefined`. A widened
projection keeps the ordinary typed location path; exact optional-property
and generic-element contracts remain eligible. This decision consumes finalized
property/index evidence, never inferred converter types or source spelling.

Managed memory is not physical native address emulation. Physical
pointer/integer conversions and layouts lacking an exact target disposition
fail before publication. Closed ordinary-number, ordinary-bigint and zero-size
leaf domains may retain identity-only descriptors: dimensions, ABI, nil,
address equality and hashing remain defined, but byte reads and writes throw
before changing source storage. They never acquire a guessed scalar codec.
Creating a managed address does not allocate byte scratch. Exact primitive
facts still require their matching codec dimensions; conflicts are rejected.
This target disposition does not change the canonical input consumed by native
targets. Scalar codec support does not imply
support for aggregate padding, floating NaN payloads, or arbitrary object
projection. Pointer flow optimization must retain any component whose raw
storage observation has not been proved equivalent. All selected layout,
ABI-token, and memory-operation uses have an explicit lowering or diagnostic;
dropping an import is never sufficient semantic consumption.

An executable record additionally requires finalized `struct`/`field` evidence
and complete mutable data-property coverage. Each selected field declaration
must join its exact schema, property type and child layout. A plain reference
record with matching offsets is not sufficient. The target consumes a
standalone immutable, type-only schema as a private type literal, rewrites its
local type queries and retains the authored public type alias. Runtime uses of
the schema are rejected rather than silently erased. Same-spelled ordinary
functions are unaffected.

Record layouts generate statically typed field lenses and a live accessor view;
the runtime never discovers fields by reflection. Raw writes mutate existing
record fields in place, including nested records, so pre-existing field
locations remain live. Selected byte order, padding, field identity and typed
root identity survive independently obtained aliases. Record codecs are
demand-driven and recursive over admitted child codecs. Field addresses
obtained through a raw record view retain its containing allocation. Narrow
byte accesses select only intersected fields, with logarithmic index lookup
rather than a whole-record refresh. Integer-record support
does not certify pointer leaves, descriptors, reference-record codecs or a
containing allocation inferred from a standalone property location.

Managed-reference words require exact pointer facts and a closed typed codec
domain. The selected outer type must itself be a pointer; a record containing
a pointer is not a pointer word. Opaque relocation tokens may preserve pointer values and complete-word
copies; they must not masquerade as native address integers or pointer bits.
Source-core owns cross-file memory-domain identity. Raw conversions consume
`selectTsonicRawLocationOperation(...).memoryType`; independently authored
layouts share a codec only when `readTsonicMemoryType(...).identity`, exact ABI
provider identity, fingerprint, byte order, address width, size, alignment,
stride and child layouts agree. Checker-local Type objects and target-derived
primitive strings are not codec-domain keys. Never repeat source-core's
pointee/layout agreement by comparing foreign checker types. The target still
owns representation admission, static imports, cyclic initialization safety
and exact alias preservation; missing shared evidence fails before printing.

Scalar width selects the codec, not the alignment or stride. Those dimensions
come independently from the finalized source layout. For example,
`memoryLayout<uint64>(abi32, 8, 4, 8)` lowers to an eight-byte codec with
four-byte alignment, not a target-host eight-byte alignment. Runtime factory
calls receive byte order, alignment, and stride explicitly; no default or
host-ABI inference is allowed. The declared pointee extent is not evidence of
a containing array or struct allocation.

Boolean storage requires the finalized boolean domain and a one-byte layout;
only zero and one are valid encodings. Floating storage requires exact float32
or float64 primitive facts, never an ordinary `number` or an alias spelling.
The codecs preserve finite values, signed zero, subnormals and infinities,
with explicit ABI byte order and float32 rounding. Encoding or decoding NaN
through managed floating memory rejects explicitly: the existing NaN-payload
boundary is not permission to silently normalize signaling or payload bits.
This boundary does not change ordinary arithmetic or canonical source facts.

A closed, dense, non-reassigned local array can supply its complete allocation
when the shared pointer-origin and array-storage queries prove that extent.
The target plans all addressed elements together: `addressOf(values[0])` and
`addressOf(values[1])` then share one typed allocation, so advancing the first
raw address by one stride reaches the second. The runtime reads and writes
only the touched byte window and preserves pre-existing typed-pointer identity.
Escapes, resizing, unproved element writes, reassignable bindings, conflicting
layouts, and non-scalar element codecs reject before printing. This does not
infer a backing array through an arbitrary source wrapper or certify Go slice
descriptors. Ordinary pointers outside this proved class keep their existing
location representation.

An exact shared `keepAlive(value)` fact lowers to the runtime's lexical
managed-reachability barrier, with the operand evaluated once at the same
position. The call, operand, argument type, and result exact-join finalized
selection evidence. A discarded read (`void value`) is not a lifetime proof.
The selected Node representation uses ECMAScript's current-job kept-object
rule; it is neither native pinning nor permission for foreign asynchronous
use after that job. No generic marker erasure may drop this obligation.

The memory owner classifies every rewrite's runtime demand exhaustively as
none, type or value. Import creation and value/type import selection consume
that same decision. A standalone lifetime call must import its executable
runtime even when its file contains no pointer types, layouts or raw operations.

TSTS owns source parsing, checking, exact nodes, marker selection, and
finalized semantic facts. The TypeScript target consumes those identities and
transforms the same TS-Go-contract AST. It does not parse source again, join by
text range, reread files, re-enter a checker, recognize marker spelling, or
patch printed text.

GoToTS owns Go execution semantics. In the selected synchronous product,
`semantics.concurrency` is `disabled`; GoToTS emits synchronous callable
signatures and direct calls. This target does not reconstruct call effects,
infer interface synchrony, or remove `Promise`, `async`, or `await`. A source
construct that requires suspension is rejected by its source or provider
owner before target publication.

The generic target accepts an explicit `execution` contract. `unrestricted`
performs no execution validation. `synchronous` validates the already-built
checked-node index and rejects every authored suspension form before any
representation plan or printer request exists. This is a source-contract gate,
not effect inference or a rewrite.

## Lowering Transaction

The target performs one bounded transaction:

```text
checked source and facts
    -> one immutable selected program index
    -> selected source-execution contract validation
    -> complete source-primitive plan
    -> complete pointer plan
    -> complete scalar plan
    -> complete representation plan
    -> prepare every source rewrite
    -> one AST traversal per source
         source primitive -> pointer -> scalar -> representation
         -> nil-check contraction -> stable static calls -> module-binding finalization
    -> exact plan-consumption joins
    -> bounded external-AST encoding batches
    -> configured printer
    -> atomic artifact publication
```

With closed-direct representation selected, a project may certify stable
static calls. Each claim names a document, a top-level class in it and
the exact number of eligible calls across the checked project. The
pointer plan owns the calls turned into converter references. The
representation plan owns eliminated calls, including both sides of an
inverse pair and stored constructions. Their retained callee evaluations
are not invocations and must not create static bindings. The project
must establish for
its complete input that the class and its static methods are immutable,
including through aliases, dynamic code and external consumers. No such
assumption is made from ordinary TypeScript method syntax. A known binding
write, decoration, computed name, base class, static block or static
initializer invalidates the class selection.

Only direct non-optional calls whose receiver resolves
to the class and whose selected signature resolves to the exact public
method body qualify. An explicit receiver parameter or any `this` or
`super` in the method keeps the original dispatch. For each selected
method, bind the original function once in a collision-free module
constant immediately after the class. Use the binding as the call target
without changing arguments, type arguments or evaluation order. The
original methods and first-class references retain their exact identity.
No generated wrapper or runtime table is required. Stale counts or lost
declarations or calls reject publication.

Across files, the project must own the whole bundled module graph and
keep the affected module namespaces private. Transport the live binding
only along the original named import and named re-export lists, with
each checked module export resolving to the same class declaration.
Reserve a name at every step. Do not add dependencies, read an imported
class eagerly, change module evaluation order or export local-only
bindings. A missing link, dynamic import, namespace observation or
wildcard exposure invalidates sharing. Ordinary public libraries cannot
certify unobserved namespaces for their published modules.

Eliding a representation call must preserve the checked type as well as the
runtime value. Compare the actual argument at the start of the substitution
with the result at its end, for direct identities and both immediate and
stored factory/projection pairs. A declaration that just returns its parameter
can still change the type. For example, converting a nominal record to a
structural row and then to a different nominal record may not substitute the
first record for the second. Keep the original type boundary if the checker
does not establish identity. Do not reconstruct it with a cast.

Block-local nil-check contraction may start at an expression statement or the
first declarator's unconditionally evaluated initializer. The same exact
first-evaluated-expression proof applies to both. It must not cross an earlier
declarator, conditional operand, effectful call target/argument, or loop
initializer. Source binding identity and absence of writes remain mandatory;
type annotations and generated names never establish dominance. Taking a
binding's address exposes a write even when the lexical name is never
assigned. A plain pointer load evaluates the pointer first in both direct
and location forms. Only the checked pointer may be shared, never its
contents; each reached location read still observes intervening stores.
An initializer anchor follows its exact finalized declaration, not the enclosing
statement identity: addressed-local lowering may split that statement. The
declaration must remain first in exactly one rewritten statement in the selected
block. Missing or duplicated anchors fail instead of using source order or text.

No source artifact is printed until every source plan succeeds. A planning,
rewrite, encoding, printer, count, or ordering failure publishes no partial
target result.

The printer transport admits at most 160 MiB for one official external-AST
file and 320 MiB for one complete request. The single-file ceiling is global,
path-independent, and no larger than half the request ceiling; batching remains
the only aggregate-growth mechanism. It is calibrated above the largest
selected full-product frame while preserving a finite fail-closed boundary.
A larger source file is rejected before that frame is sent rather than split
by text, assigned a privileged path, or sent through an unbounded request.

The target's print owner selects a complete immutable finite budget for the
public TSTS encoder: 4,194,304 node rows, 2,097,152 string entries, and an
encoded-byte ceiling derived from that same 160 MiB frame owner. A complete
1,040-file production measurement requires 150,556,128 bytes, 3,322,062 node
rows and 1,198,310 string entries for its largest frame. The byte ceiling has
approximately 11% headroom over that complete frame, not merely over its first
rejected reservation. Other encoder dimensions retain the shared
defaults. TSTS owns validation and incremental wire-byte accounting; the target
neither copies its accounting nor bypasses it. Process-memory guards remain
independent because source ASTs and transient tables are not wire bytes.

## Selected Program Index

One immutable owner may census selected nodes, syntax kinds, authored visible
names, and binding writes required by enabled representation families. It is
not an intermediate language representation and carries no target-independent
semantics. A family may request only the indexes it consumes. No family builds
a second whole-program node census or source-reference graph.

Source references, selected declarations, types, and operations come from the
canonical Tsonic source API. The target does not retain a duplicate reference
index.

## Certified Representation Transport

A selected product may provide one immutable, versioned set of certified
generic-kernel callable identities. Selection exact-joins the import module,
export, resolved declaration, and selected signature from the checked tree.
The certificate admits only a parameter whose authored type structurally
refers to a type parameter owned by that same selected kernel declaration.
Concrete parameters on the same callable remain external boundaries.

This contract says only that the generic-owned shape transports the caller's
already-selected representation through its caller-owned operation facets. It
does not grant the kernel authority to choose a representation, expose a
concrete provider carrier, or make an arbitrary external call transparent.
Missing, stale, duplicate, ambiguously imported, same-spelled, or non-generic
evidence retains canonical lowering. No kernel body, path suffix, or spelling
heuristic is inspected by the target.

## Representation Families

### Pointers

An unwritten property declaration alone does not certify a stable address.
A structural view can name the same storage through another declaration.
Snapshot a field only when its receiver is a closed, unaliased local allocation
and the selected field is its own stable data property. An escaping receiver,
an arbitrary call result, or an unproved nested path requires a live location.
Apply the same stability decision before scalar and object selection.

An explicitly supplied stable-field contract is narrower: it does not
erase the pointer or close an open flow. It permits a retained location
to hold its referent directly, retaining the exact owner and storage key.
The producer certifies an ordinary object field initialized before any
address escapes, never replaced through any alias (including structural
views or writes through pointers). Mutating the referent is permitted.
The project must invalidate this assumption with its reviewed input. It
is not a general inference from absence of visible writes.

With closed pointer planning selected, each contract names a source
declaration document, top-level owner, field, address document and exact
count of ordinary address operations there. Both identities come from
the original checked address fact. The field is either a class instance
property or a required property signature in the explicit record type of
an initialized, unwritten top-level constant. In the latter case the
constant names the declaring record, not the addressed instance. An
inferred shape, a shared interface, a nested annotation or an optional
property cannot establish that ownership. A factory and a reflective
visitor can take addresses of the same field through different parents.
Only the contracted producer may retain its value. Reject ambiguous or unmatched claims, changed counts,
known writes, projections, nested locations and registered memory views.
All other properties retain their usual address policy. The profile
identity includes the complete ordered contract.

Canonical pointer lowering remains the exact fallback for open, escaping,
nullable, identity-observed, unsafe, indirect, or unresolved flows. A complete
closed component may select:

- a scalar snapshot when no write can be observed;
- one mutable cell when scalar alias mutation is required; or
- the represented object when the complete flow is closed. Whole-pointee
  replacement is allowed only when one exact class-shape proof accounts for
  every mutable instance field as a public constructor property. The target
  then adds one collision-free instance replacement method and rewrites every
  admitted store to that method, preserving object identity for all aliases.
  An undecorated, named static readonly field initialized by an identifier
  resolving to a project function with a body installs code on the class,
  not storage on the instance. Neither binding may be reassigned. Keep the
  initializer and the call intact; do not copy the static field or use its
  presence to infer whether the function's pointer flow is closed.
  The shape capability is class-owned while admission is component-owned: a
  blocker in one disconnected component retains that component canonically but
  cannot erase the proved capability for another component of the same class.

Every definition, reference, assignment, argument, result, and storage member
in the component changes atomically. A local exception invalidates the
optimization and retains the canonical pointer representation.

A fact-selected allocation that retains the canonical representation is one
root `Location<T>` object. The root is its own `storageIdentity`, its
`storageKey` is `undefined`, and its mutable `value` is the allocated value.
The target emits one collision-safe root-location class in each source file
that owns such allocations and rewrites every exact allocate fact in that file
to a construction of that class. The shared runtime remains the sole owner of
location equality, hashing, binding, property addressing, nesting, and
projection. A retained allocation never calls a second constructor that adds
a redundant identity object, and a source file with no retained allocation
receives no root-location class.

Direct pointer-key maps require one checked hash and equality pair in
each of the private entry search, store and deletion methods. Only the
two lookup methods consume the borrowed search result. The hash table
holds the first typed entry of each chain directly. Its constructor, empty
storage construction and aliases must agree on the same key/value entry
declaration. The key is immutable. Both data fields and the recursive
link must bind to that declaration's own parameters in order. An external
type without those checked references cannot select this optimization.
Store declares its copied entry after the replacement check;
delete unlinks the match. Lower the whole map to identity-and-key storage
only when these uses, the storage bindings and the copy operations are
resolved together.
The selected map uses the runtime LocationMap. Index the first address of
an identity directly in insertion order. Only a second distinct field of
that identity needs an additional slot. A field retains its position when
the first is removed. A new insertion always appends. The target retains
copy operations and nil behavior; the runtime indexes the original address
and never reads its pointee or infers the address from the stored copy.

The replacement proof rejects inheritance, heritage consumers, decorators,
accessors, computed or private state, nonempty constructors, omitted mutable
fields, declaration boundaries, and mutable class bindings. Ambient readonly
type sentinels carry no runtime state and are excluded explicitly. Nullable
pointer operands retain their source nil guard; only a checked non-nullable
left operand permits guard contraction.

Pointer flow follows the left side of `pointer ?? fail()` when the right
side never returns. This identifies the pointer on success, not permission
to erase the failure. Immediate projection fusion and projected property
address fusion consume only operands separated by erased syntax. A guard
between operations stays at its original evaluation point, including before
a store's value expression.

### Scalars

Target-neutral source primitives are required lowering, not an optimization.
Every exact finalized `sourcePrimitive` fact becomes its declared TypeScript
runtime base (`boolean`, `number`, `bigint`, `string`, or `object`), and its
explicit type-only import binding is erased. Selection comes only from the
TSTS fact attached to the checked node; local aliases with the same spelling
are ordinary TypeScript. Every planned type and binding exact-joins one
consumed original node. A value import, unsupported fact location, or external
primitive re-export fails before printing rather than retaining a marker-module
dependency or guessing from text.

Named type imports are the admitted binding form. The finalized navigation
contract does not currently expose exact namespace-receiver-to-import edges,
so a namespace-selected primitive fails before printing. The target does not
reconstruct that missing edge from local spelling or source text.

Semantic families consume their own exact marker bindings, while the shared
module-binding finalizer owns physical removal and empty-container pruning.
This permits one namespace binding to serve multiple selected families without
one family hiding the original node from another family's consumption join.
The sealed optimization evidence reports the exact primitive type-reference
and removable-binding denominators independently of optional optimizations.

An imported or nominal scalar wrapper becomes a primitive only when every
construction, use, store, return, and consumer in its complete component has
the same observable behavior. Otherwise the wrapper remains.

### Representation Projections

Identity callables and stored wrappers may be removed only when the complete
owner/call/argument/parameter or storage component is exact. The plan records
every expected rewrite, and finalization exact-joins each record to one
consumed original node.

## Generated Names

Record schemas are compile-time value-record declarations, not runtime objects.
A standalone schema used only through `typeof` becomes an ordinary type alias
under its existing authored binding. Exact imported type queries become type
references to that binding; imports and re-exports retain their authored names.
A schema with its own local type alias retains that alias and uses the existing
collision-safe internal shape name. Finalized declaration uses and schema facts
own this transport. Observable schema values, mutation and missing facts still
fail before printing. Ordinary same-spelled objects are not schemas.
Queries of a schema's value members (for example `typeof Shape.value`) are
not whole-record transports and fail explicitly rather than acquiring the
record's type or leaving a dangling value query after erasure.

One program-scoped name owner selects every target-generated binding. A name
must not collide with any authored identifier visible where it is introduced,
another generated name, an import, parameter, type parameter, local, member,
or declaration. Names are deterministic and semantic; random or hash-only
suffixes are forbidden.

## Evidence

The one lowering source set includes all checked project implementations and
authored declaration files carrying selected neutral marker or primitive
facts. Virtual provider models and unmarked library declarations are not
target-owned outputs. Declaration trees use the same exact-fact planners,
generated-name owner, TS-Go AST rewrites, printer and consumption joins as
implementation trees. An omitted selected declaration fails membership before
printing. Consumers must install lowered declarations with their provider
package atomically; reinstalling the canonical surface afterward is invalid.

Every enabled family reports exact optimized and retained denominators.
Retained entries carry bounded typed reasons and authored occurrence identity.
Evidence is immutable and emitted only after the complete lowering
transaction seals. It records the selected source-execution contract, exact
source membership, representation-family denominators, and the selected
representation-transport contract digest, denominator, and selected-call
count. It contains no cooperative-effect schema.

## Deleted Architecture

The synchronous target contains no effect graph, interface-effect solver,
callable/return/storage effect provenance, provider or source effect manifest,
thenability proof, Promise-boundary rewrite, or runtime return-effect facts.
Those paths are not compatibility options.
