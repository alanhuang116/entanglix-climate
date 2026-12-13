import Footer from "@/components/Footer";
import Hero from "@/components/Hero";
import Nav from "@/components/Nav";
import Clients from "@/components/sections/Clients";
import Contact from "@/components/sections/Contact";
import Delivery from "@/components/sections/Delivery";
import Evidence from "@/components/sections/Evidence";
import Lab from "@/components/sections/Lab";
import Overview from "@/components/sections/Overview";
import Products from "@/components/sections/Products";
import Scale from "@/components/sections/Scale";

export default function Home() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <Overview />
        <Products />
        <Clients />
        <Scale />
        <Lab />
        <Evidence />
        <Delivery />
        <Contact />
      </main>
      <Footer />
    </>
  );
}
