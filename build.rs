use base64::{engine::general_purpose::STANDARD, Engine};
use flate2::{write::ZlibEncoder, Compression};
use std::{env, fs, io::Write, path::PathBuf};

fn main() {
    // Stay below the Windows command line limit even with an embedded server.
    for name in ["tools", "compiler"] {
        let path = format!("src/{name}.cjs");
        println!("cargo:rerun-if-changed={path}");
        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::best());
        encoder.write_all(&fs::read(path).unwrap()).unwrap();
        let data = STANDARD.encode(encoder.finish().unwrap());
        let js = format!(
            "eval(require('node:zlib').inflateSync(Buffer.from('{data}','base64')).toString())"
        );
        assert!(js.len() < 32000);
        fs::write(
            PathBuf::from(env::var_os("OUT_DIR").unwrap()).join(format!("{name}.js")),
            js,
        )
        .unwrap();
    }
}
