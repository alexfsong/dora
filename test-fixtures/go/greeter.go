package main

import "strings"

type Greeter interface {
	Greet(name string) string
}

type Polite struct{}

func (Polite) Greet(name string) string {
	return "Hello, " + strings.Title(name) + "!"
}

type Loud struct{}

func (Loud) Greet(name string) string {
	return "HEY " + strings.ToUpper(name) + "!"
}
