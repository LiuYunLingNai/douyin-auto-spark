package main

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

func check(err error) {
	if err != nil {
		panic(err)
	}
}

func add(archive *zip.Writer, name string, data []byte, mode os.FileMode) {
	header := &zip.FileHeader{Name: "douyin-auto-spark/" + filepath.ToSlash(name), Method: zip.Deflate}
	header.SetMode(mode)
	entry, err := archive.CreateHeader(header)
	check(err)
	_, err = entry.Write(data)
	check(err)
}

func read(path string) []byte {
	data, err := os.ReadFile(path)
	check(err)
	return data
}

func main() {
	var manifest struct{ Hashes map[string]string }
	check(json.Unmarshal(read("bridge/release.json"), &manifest))
	patterns := []string{
		"LICENSE", "README.md", "package.json", "index.js", "guoba.support.js", "apps/*.js", "guoba/*.js", "components/*.js",
		"config/help.js", "config/default_config.yaml", "assets/yiyan.json", "assets/emojis.json",
		"resources/render/common.css", "resources/render/*/index.html", "bridge/*.mjs", "bridge/*.go", "bridge/release.json",
	}
	for target, hash := range manifest.Hashes {
		extension := ""
		if strings.HasPrefix(target, "windows-") {
			extension = ".exe"
		}
		binary := read("artifacts/release/jumpbyte-" + target + extension)
		if fmt.Sprintf("%x", sha256.Sum256(binary)) != hash {
			panic("Checksum mismatch: " + target)
		}
		path := "artifacts/release/douyin-auto-spark-" + target + ".zip"
		file, err := os.Create(path)
		check(err)
		archive := zip.NewWriter(file)
		for _, pattern := range patterns {
			paths, err := filepath.Glob(pattern)
			check(err)
			if len(paths) == 0 {
				panic("Missing " + pattern)
			}
			for _, source := range paths {
				add(archive, source, read(source), 0644)
			}
		}
		add(archive, "artifacts/jumpbyte"+extension, binary, 0755)
		check(archive.Close())
		check(file.Close())
		fmt.Println(path)
	}
}
