import Reveal from "../Reveal";
import Chain from "./Chain";
import FlowDiagram from "./FlowDiagram";
import Head from "./Head";

export default function Overview() {
  return (
    <section id="overview" className="relative py-24 lg:py-32">
      <div className="wrap">
        <Head
          index="01"
          kicker="What climate intelligence is"
          title={
            <>
              <span className="quiet">Hazard models tell you where the water goes.</span>{" "}
              We reveal what&rsquo;s at stake.
            </>
          }
          lede="A flood depth, a wind speed or a fire perimeter is not a risk measure. Climate intelligence carries each hazard through to the building and on to the balance sheet: how badly the structure is damaged, what it costs to repair, and what that does to the loan or the policy written on it."
        />
        <Reveal>
          <FlowDiagram />
        </Reveal>
        <Chain />
      </div>
    </section>
  );
}
