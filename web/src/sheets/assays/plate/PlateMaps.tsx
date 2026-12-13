// The plate map step of the plate wizard: one map for every plate, or
// (P-116) a map per plate of a multi-plate run. Turning per-plate maps on
// copies plate 1's map to every other plate, to be edited on its tab;
// turning them off puts plate 1's map back on every plate, with Undo.
import { useState } from "react";
import { Button, notify, Tabs } from "../../../components/ui";
import { mapFor, type PlateMap, type PlateOptions } from "./model";
import PlateMapEditor from "./PlateMapEditor";

export default function PlateMaps({ options: o, plates, onChange }: {
  options: PlateOptions;
  /** The table's plates (readings), for the wells' tooltips and the tabs. */
  plates: (number | null)[][][];
  onChange: (patch: Partial<PlateOptions>) => void;
}) {
  const [at, setAt] = useState("0");
  const perPlate = !!o.plateMaps && plates.length > 1;
  const unit = o.unit || "µM";

  const turnOn = () => {
    const plateMaps: Record<string, PlateMap> = {};
    for (let k = 2; k <= plates.length; k++) plateMaps[String(k)] = { ...mapFor(o, k - 1) };
    onChange({ plateMaps });
  };
  const turnOff = () => {
    const before = o.plateMaps;
    onChange({ plateMaps: undefined });
    setAt("0");
    notify("Plate 1's map serves every plate again.", { tone: "success",
      action: { label: "Undo", onAction: () => onChange({ plateMaps: before }) } });
  };
  const setMap = (k: number, wells: PlateMap) => (k === 0 ? onChange({ wells })
    : onChange({ plateMaps: { ...o.plateMaps, [String(k + 1)]: wells } }));

  if (plates.length < 2) {
    return <PlateMapEditor format={o.format} wells={o.wells} unit={unit} values={plates[0]}
      onChange={(wells) => onChange({ wells })} />;
  }
  const k = Math.min(Number(at), plates.length - 1);
  return (
    <div className="plate-maps">
      <label className="check-row">
        <input type="checkbox" checked={perPlate} onChange={(e) => (e.target.checked ? turnOn() : turnOff())} />
        <span>A different map for each plate (each starts as a copy of plate 1's)</span>
      </label>
      {perPlate ? (
        <Tabs value={String(k)} onValueChange={setAt}>
          <Tabs.List aria-label="Plate maps">
            {plates.map((_, i) => <Tabs.Tab key={i} value={String(i)}>Plate {i + 1}</Tabs.Tab>)}
          </Tabs.List>
          <Tabs.Panel value={String(k)}>
            {k > 0 && (
              <div className="wizard-row">
                <Button size="sm" onClick={() => {
                  const before = mapFor(o, k);
                  setMap(k, { ...o.wells });
                  notify(`Copied plate 1's map to plate ${k + 1}.`, { tone: "success",
                    action: { label: "Undo", onAction: () => setMap(k, before) } });
                }}>Copy plate 1's map here</Button>
              </div>
            )}
            <PlateMapEditor key={k} format={o.format} wells={mapFor(o, k)} unit={unit} values={plates[k]}
              onChange={(wells) => setMap(k, wells)} />
          </Tabs.Panel>
        </Tabs>
      ) : (
        <PlateMapEditor format={o.format} wells={o.wells} unit={unit} values={plates[0]}
          onChange={(wells) => onChange({ wells })} />
      )}
    </div>
  );
}
