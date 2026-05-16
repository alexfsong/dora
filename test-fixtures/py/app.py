from greeter import greet


def main(name: str) -> None:
    print(greet(name))


if __name__ == "__main__":
    main("world")
