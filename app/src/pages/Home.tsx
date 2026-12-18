import { labPrefix } from "@stellar-scaffold/app-lib"
import React from "react"
import { Link } from "react-router-dom"
import styles from "./Home.module.css"

const Home: React.FC = () => (
	<div className={styles.Home}>
		<div>
			<h1>Orbit Duel — build in progress</h1>
			<p>
				This is the Scaffold Stellar shell for Orbit Duel. The full game UI is
				not built yet; STEP 0/1 only ships the ZK proving spike.
			</p>
			<p>
				<a href="/spike.html">Open the proving spike</a> (Noir/UltraHonk proof
				in a Web Worker, Spike B).
			</p>
		</div>

		<div className="card">
			<h2>Spike status</h2>
			<p>
				Spike A: proof verification on Stellar testnet is live at contract{" "}
				<code>CDEE57RHTDMYD6GJBXJ7YIMOYABC43MVVFZWXCY5VUGLSPDHWI3NV22B</code>.
				See <code>REAL_VS_MOCKED.md</code> for tx hashes and caveats.
			</p>
			<p>
				Spike B: browser proving benchmark runs at <code>/spike.html</code>.
			</p>
		</div>

		<section className={styles.cards}>
			<div className="card">
				<p>
					Browse transactions with the{" "}
					<Link to={labPrefix()}>Transaction Explorer</Link>
				</p>
			</div>
		</section>
	</div>
)

export default Home
