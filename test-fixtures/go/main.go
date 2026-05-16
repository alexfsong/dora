package main

import (
	"fmt"
	"os"
)

func pick(mode string) Greeter {
	if mode == "loud" {
		return Loud{}
	}
	return Polite{}
}

func main() {
	mode := "polite"
	if len(os.Args) > 1 {
		mode = os.Args[1]
	}
	g := pick(mode)
	fmt.Println(g.Greet("world"))
}
