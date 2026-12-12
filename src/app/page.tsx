import Footer from "@/components/Footer";
import Hero from "@/components/Hero";
import Nav from "@/components/Nav";
import Contact from "@/components/sections/Contact";
import Delivery from "@/components/sections/Delivery";
import Evidence from "@/components/sections/Evidence";
import Lab from "@/components/sections/Lab";
import Perils from "@/components/sections/Perils";
import Solutions from "@/components/sections/Solutions";
import Statement from "@/components/sections/Statement";

export default function Home() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <Statement />
        <Perils />
        <Lab />
        <Solutions />
        <Evidence />
        <Delivery />
        <Contact />
      </main>
      <Footer />
    </>
  );
}
